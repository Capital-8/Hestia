/**
 * Painel/faixa de **Modo vídeo** (`G-video`) acoplado na parte inferior do palco do Render:
 * clipes por cena (duração, transição suave/corte/parada, animar hora), prévia em tempo real com
 * barra arrastável, ajustes de saída (1280×720 / 1920×1080 / 3840×2160, 24/30/60 fps, Rápido/Final),
 * botão Gerar vídeo e aviso quando o codificador `ffmpeg` ainda não está instalado.
 */

import { useEffect, useMemo, useState, type ReactElement } from 'react';
import {
  DEFAULT_RENDER_VIDEO,
  RENDER_VIDEO_FPS,
  RENDER_VIDEO_LIMITS,
  type RenderSavedView,
  type RenderVideoClip,
  type RenderVideoFps,
  type RenderVideoQuality,
  type RenderVideoSettings,
  type RenderVideoTransition,
} from '@hestia/model';
import type { SceneCamera } from '@hestia/plugin-api';
import { useT } from '../../editor/i18n.ts';
import {
  construirKeyframesDeVideo,
  duracaoTotalVideo,
  interpolarCameraEmTempo,
  resolverClipesPadrao,
  totalQuadrosVideo,
} from '../../render/video/interpolacao.ts';

export interface VideoStripProps {
  cenas: readonly RenderSavedView[];
  video: RenderVideoSettings;
  disabled?: boolean;
  ffmpegAvailable?: boolean;
  videoNotice?: string | null;
  onChangeVideo: (next: RenderVideoSettings) => void;
  onPreverFrame: (camera: SceneCamera, hour?: number) => void;
  onGerarVideo: () => void;
  onOpenOptionalComponents?: () => void;
  onDismissNotice?: () => void;
}

export function VideoStrip(props: VideoStripProps): ReactElement {
  const {
    cenas,
    video,
    disabled = false,
    ffmpegAvailable = false,
    videoNotice = null,
    onChangeVideo,
    onPreverFrame,
    onGerarVideo,
    onOpenOptionalComponents,
    onDismissNotice,
  } = props;
  const { t } = useT();

  const clipes = useMemo(() => resolverClipesPadrao(cenas, video), [cenas, video]);
  const keyframes = useMemo(() => construirKeyframesDeVideo(cenas, clipes), [cenas, clipes]);
  const duracaoTotal = useMemo(() => duracaoTotalVideo(clipes), [clipes]);
  const quadrosTotal = useMemo(() => totalQuadrosVideo(duracaoTotal, video.fps), [duracaoTotal, video.fps]);
  const cenasPorSlot = useMemo(() => new Map(cenas.map((c) => [c.slot, c])), [cenas]);

  const [playing, setPlaying] = useState(false);
  const [cursorS, setCursorS] = useState(0);

  useEffect(() => {
    if (cursorS > duracaoTotal) setCursorS(0);
  }, [cursorS, duracaoTotal]);

  useEffect(() => {
    if (!playing || keyframes.length === 0 || duracaoTotal <= 0) return;
    let last = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const dt = Math.max(0, (now - last) / 1000);
      last = now;
      setCursorS((prev) => {
        const next = prev + dt;
        if (next >= duracaoTotal) {
          setPlaying(false);
          const estado = interpolarCameraEmTempo(keyframes, duracaoTotal);
          if (estado) onPreverFrame(estado.camera, estado.hour);
          return duracaoTotal;
        }
        const estado = interpolarCameraEmTempo(keyframes, next);
        if (estado) onPreverFrame(estado.camera, estado.hour);
        return next;
      });
    }, 33);
    return () => clearInterval(timer);
  }, [playing, keyframes, duracaoTotal, onPreverFrame]);

  const atualizarClipe = (idx: number, patch: Partial<RenderVideoClip>): void => {
    const nextClips = clipes.map((c, i) => (i === idx ? { ...c, ...patch } : c));
    onChangeVideo({ ...video, clips: nextClips });
  };

  const buscarEmTempo = (tempoS: number): void => {
    const tClamp = Math.max(0, Math.min(duracaoTotal, tempoS));
    setCursorS(tClamp);
    const estado = interpolarCameraEmTempo(keyframes, tClamp);
    if (estado) onPreverFrame(estado.camera, estado.hour);
  };

  const resValue = `${video.width}x${video.height}`;
  const podeGerar = !disabled && keyframes.length >= 1 && duracaoTotal > 0;

  return (
    <div className="rv-video-body" data-testid="video-strip">
      <div className="rv-video-controls">
        <div className="rv-video-transport">
          <button
            type="button"
            id="rv-video-play"
            className="rv-cenas-btn"
            disabled={keyframes.length === 0 || duracaoTotal <= 0}
            onClick={() => {
              if (!playing && cursorS >= duracaoTotal) setCursorS(0);
              setPlaying((p) => !p);
            }}
          >
            {playing ? '⏸' : '▶'} {t(playing ? 'rv_video_pause_preview' : 'rv_video_play_preview')}
          </button>
          <button
            type="button"
            id="rv-video-stop"
            className="rv-cenas-btn"
            disabled={keyframes.length === 0}
            onClick={() => {
              setPlaying(false);
              buscarEmTempo(0);
            }}
          >
            ⏹ {t('rv_video_stop_preview')}
          </button>
          <input
            type="range"
            id="rv-video-scrubber"
            className="rv-video-scrubber"
            min={0}
            max={Math.max(0.25, duracaoTotal)}
            step={0.05}
            value={Math.min(cursorS, Math.max(0.25, duracaoTotal))}
            disabled={keyframes.length === 0 || duracaoTotal <= 0}
            aria-label={t('rv_video_timeline')}
            onChange={(e) => buscarEmTempo(Number(e.target.value))}
          />
          <span className="rv-video-readout">
            {cursorS.toFixed(1)}s / {duracaoTotal.toFixed(1)}s · {quadrosTotal} q
          </span>
        </div>

        <div className="rv-video-settings">
          <label className="rv-video-field">
            <span>{t('rv_video_name')}</span>
            <input
              type="text"
              id="rv-video-name"
              value={video.name}
              maxLength={80}
              onChange={(e) => onChangeVideo({ ...video, name: e.target.value })}
            />
          </label>
          <label className="rv-video-field">
            <span>{t('rv_video_resolution')}</span>
            <select
              id="rv-video-resolution"
              value={resValue}
              onChange={(e) => {
                const [w, h] = e.target.value.split('x').map(Number);
                if (w && h) onChangeVideo({ ...video, width: w, height: h });
              }}
            >
              {RENDER_VIDEO_LIMITS.resolutions.map(([w, h]) => (
                <option key={`${w}x${h}`} value={`${w}x${h}`}>
                  {w}×{h}
                </option>
              ))}
            </select>
          </label>
          <label className="rv-video-field">
            <span>{t('rv_video_fps')}</span>
            <select
              id="rv-video-fps"
              value={video.fps}
              onChange={(e) => onChangeVideo({ ...video, fps: Number(e.target.value) as RenderVideoFps })}
            >
              {RENDER_VIDEO_FPS.map((f) => (
                <option key={f} value={f}>
                  {f} fps
                </option>
              ))}
            </select>
          </label>
          <label className="rv-video-field">
            <span>{t('rv_video_quality')}</span>
            <select
              id="rv-video-quality"
              value={video.quality}
              onChange={(e) => onChangeVideo({ ...video, quality: e.target.value as RenderVideoQuality })}
            >
              <option value="fast">{t('rv_video_quality_fast')}</option>
              <option value="final">{t('rv_video_quality_final')}</option>
            </select>
          </label>
          {video.quality === 'final' ? (
            <label className="rv-video-field">
              <span>{t('rv_video_samples')}</span>
              <input
                type="number"
                id="rv-video-samples"
                min={RENDER_VIDEO_LIMITS.minSamples}
                max={RENDER_VIDEO_LIMITS.maxSamples}
                value={video.samplesPerFrame ?? DEFAULT_RENDER_VIDEO.samplesPerFrame ?? 16}
                onChange={(e) => {
                  const n = Math.max(1, Math.min(256, Math.round(Number(e.target.value) || 16)));
                  onChangeVideo({ ...video, samplesPerFrame: n });
                }}
              />
            </label>
          ) : null}
          <button
            type="button"
            id="rv-video-generate"
            className="rv-cenas-btn rv-cenas-btn-primary"
            disabled={!podeGerar}
            onClick={onGerarVideo}
          >
            {t('rv_video_generate')}
          </button>
        </div>
      </div>

      {!ffmpegAvailable ? (
        <div className="rv-video-notice" data-testid="video-ffmpeg-hint">
          <span>{t('rv_video_missing_ffmpeg_hint')}</span>
          {onOpenOptionalComponents ? (
            <button type="button" id="rv-video-install-ffmpeg" className="rv-cenas-btn" onClick={onOpenOptionalComponents}>
              {t('rv_video_install_ffmpeg')}
            </button>
          ) : null}
        </div>
      ) : null}

      {videoNotice ? (
        <div className="rv-video-notice" role="status">
          <span>{videoNotice}</span>
          {onOpenOptionalComponents ? (
            <button type="button" className="rv-cenas-btn" onClick={onOpenOptionalComponents}>
              {t('rv_video_install_ffmpeg')}
            </button>
          ) : null}
          {onDismissNotice ? (
            <button type="button" className="rv-cenas-btn" onClick={onDismissNotice}>
              ✕
            </button>
          ) : null}
        </div>
      ) : null}

      {keyframes.length === 0 ? (
        <p className="rv-cenas-vazia">{t('rv_video_need_scenes')}</p>
      ) : (
        <ol className="rv-cenas-track rv-video-clips">
          {clipes.map((clipe, idx) => {
            const cena = cenasPorSlot.get(clipe.slot);
            if (!cena) return null;
            const nome = cena.name ?? t('rv_cena_padrao', { n: String(cena.slot) });
            const isLast = idx === clipes.length - 1;
            return (
              <li key={`${clipe.slot}-${idx}`} className="rv-video-clip-card">
                <div className="rv-video-clip-head">
                  {cena.thumb ? <img className="rv-video-clip-thumb" src={cena.thumb} alt="" /> : <span className="rv-video-clip-thumb-empty">{cena.slot}</span>}
                  <strong className="rv-cenas-nome">{nome}</strong>
                </div>
                <div className="rv-video-clip-fields">
                  <label>
                    <span>{t('rv_video_duration_s')}</span>
                    <input
                      type="number"
                      min={RENDER_VIDEO_LIMITS.minDurationS}
                      max={RENDER_VIDEO_LIMITS.maxDurationS}
                      step={0.5}
                      value={clipe.durationS}
                      onChange={(e) => {
                        const val = Math.max(0.25, Math.min(120, Number(e.target.value) || 4));
                        atualizarClipe(idx, { durationS: val });
                      }}
                    />
                  </label>
                  <label>
                    <span>{t('rv_video_transition')}</span>
                    <select
                      value={clipe.transition}
                      onChange={(e) => atualizarClipe(idx, { transition: e.target.value as RenderVideoTransition })}
                    >
                      <option value="smooth">{t('rv_video_trans_smooth')}</option>
                      <option value="cut">{t('rv_video_trans_cut')}</option>
                      <option value="hold">{t('rv_video_trans_hold')}</option>
                    </select>
                  </label>
                  {!isLast ? (
                    <label className="rv-video-check">
                      <input
                        type="checkbox"
                        checked={clipe.animateHour === true}
                        onChange={(e) => atualizarClipe(idx, { animateHour: e.target.checked })}
                      />
                      <span>{t('rv_video_animate_hour')}</span>
                    </label>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
