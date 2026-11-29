import { memo, type ReactElement } from 'react';
import {
  DEFAULT_RENDER_VIDEO,
  RENDER_VIDEO_FPS,
  RENDER_VIDEO_LIMITS,
  RENDER_VIDEO_OUTPUT_FORMATS,
  type RenderVideoFps,
  type RenderVideoOutputFormat,
  type RenderVideoQuality,
  type RenderVideoSettings,
} from '@hestia/model';
import { useT } from '../../editor/i18n.ts';
import { Icon } from '../Icon.tsx';

function formatarTempoCurto(segundos: number): string {
  const s = Math.max(0, Math.round(segundos));
  const min = Math.floor(s / 60);
  const rem = s % 60;
  return min > 0 ? `${min}m ${String(rem).padStart(2, '0')}s` : `${rem}s`;
}

export interface VideoExportBarProps {
  video: RenderVideoSettings;
  outputFormat: RenderVideoOutputFormat;
  totalFrames: number;
  estimatedSeconds: number;
  podeGerar: boolean;
  ffmpegAvailable: boolean;
  videoNotice: string | null;
  hasEnoughKeyframes: boolean;
  onChangeVideo: (next: RenderVideoSettings) => void;
  onGerarVideo: () => void;
  onOpenOptionalComponents?: () => void;
  onDismissNotice?: () => void;
}

/** Barra inferior de parâmetros, estimativa e avisos da exportação de vídeo. */
export const VideoExportBar = memo(function VideoExportBar({
  video,
  outputFormat,
  totalFrames,
  estimatedSeconds,
  podeGerar,
  ffmpegAvailable,
  videoNotice,
  hasEnoughKeyframes,
  onChangeVideo,
  onGerarVideo,
  onOpenOptionalComponents,
  onDismissNotice,
}: VideoExportBarProps): ReactElement {
  const { t } = useT();
  const resValue = `${video.width}x${video.height}`;

  return (
    <>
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
        <label className="rv-video-field">
          <span>{t('rv_video_format')}</span>
          <select
            id="rv-video-format"
            value={outputFormat}
            onChange={(e) =>
              onChangeVideo({ ...video, outputFormat: e.target.value as RenderVideoOutputFormat })
            }
          >
            {RENDER_VIDEO_OUTPUT_FORMATS.map((fmt) => (
              <option key={fmt} value={fmt}>
                {t(fmt === 'png' ? 'rv_video_format_png' : 'rv_video_format_mp4')}
              </option>
            ))}
          </select>
        </label>

        {totalFrames > 0 ? (
          <span className="rv-tl-estimate">
            {t('rv_video_estimate', { time: formatarTempoCurto(estimatedSeconds) })}
          </span>
        ) : null}

        <button
          type="button"
          id="rv-video-generate"
          className="rv-cenas-btn rv-cenas-btn-primary"
          disabled={!podeGerar}
          onClick={onGerarVideo}
        >
          <Icon name="film" size={14} />
          <span>{t('rv_video_generate')}</span>
        </button>
      </div>

      {!ffmpegAvailable && outputFormat === 'mp4' ? (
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
            <button type="button" className="rv-cenas-btn" onClick={onDismissNotice} aria-label={t('dlm_btn_close')}>
              <Icon name="close" size={12} />
            </button>
          ) : null}
        </div>
      ) : null}

      {!hasEnoughKeyframes ? <p className="rv-cenas-vazia">{t('rv_video_need_scenes')}</p> : null}
    </>
  );
});
