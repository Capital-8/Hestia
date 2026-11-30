import { memo, type ReactElement } from 'react';
import type { RenderSavedView } from '@hestia/model';
import { useT } from '../../../editor/i18n.ts';
import type { RenderScenesStripMode } from '../../../editor/renderView.ts';
import { Icon } from '../../Icon.tsx';

export interface RenderPanelScenesProps {
  cenas: readonly RenderSavedView[];
  stripOpen: boolean;
  stripMode: RenderScenesStripMode;
  readOnly?: boolean;
  videoBlocked?: boolean;
  ffmpegAvailable?: boolean;
  onGoTo: (slot: number) => void;
  onSaveNew: () => void;
  onToggleStrip: () => void;
  onSetStripMode: (mode: RenderScenesStripMode) => void;
  onGenerateVideo: () => void;
}

/**
 * Aba compacta "Cenas e Vídeo" na lateral do Render.
 * A faixa completa com miniaturas/timeline fica encaixada embaixo do palco (`<CenasLista />`).
 */
export const ScenesPanelSection = memo(function ScenesPanelSection(props?: RenderPanelScenesProps): ReactElement {
  const { t } = useT();
  const cenas = props?.cenas ?? [];
  const stripOpen = props?.stripOpen ?? true;
  const stripMode = props?.stripMode ?? 'scenes';
  const disabled = props?.readOnly === true || !props;

  return (
    <div className="rp-sec" data-section="scenes">
      <div className="rp-sec-head">
        <span className="rp-sec-title">{t('render.scenes.title')}</span>
      </div>
      <div className="rp-sec-body rp-scenes-body">
        <p className="rp-note">{t('render.scenes.stripHint')}</p>

        <div className="rp-scenes-actions">
          <button
            type="button"
            className="rp-btn rp-btn-primary"
            disabled={disabled}
            onClick={() => props?.onSaveNew()}
          >
            <Icon name="plus" size={13} />
            <span>{t('rv_cenas_nova').replace(/^\+\s*/, '')}</span>
          </button>
          <button
            type="button"
            className="rp-btn"
            disabled={!props}
            aria-pressed={stripOpen}
            onClick={() => props?.onToggleStrip()}
          >
            {stripOpen ? t('render.scenes.hideStrip') : t('render.scenes.showStrip')}
          </button>
        </div>

        <div className="rp-scenes-mode" role="group" aria-label={t('rv_video_mode')}>
          <button
            type="button"
            className="rp-btn"
            data-active={stripMode === 'scenes' ? 'true' : undefined}
            aria-pressed={stripMode === 'scenes'}
            disabled={!props}
            onClick={() => props?.onSetStripMode('scenes')}
          >
            {t('rv_cenas_titulo')} ({cenas.length})
          </button>
          <button
            type="button"
            className="rp-btn"
            data-active={stripMode === 'video' ? 'true' : undefined}
            aria-pressed={stripMode === 'video'}
            disabled={!props}
            onClick={() => props?.onSetStripMode('video')}
          >
            <Icon name="film" size={13} />
            <span>{t('rv_video_mode')}</span>
          </button>
        </div>

        {cenas.length === 0 ? (
          <p className="rp-empty">{t('render.scenes.empty')}</p>
        ) : (
          <ul className="rp-scenes-list">
            {cenas.map((cena) => (
              <li key={cena.slot}>
                <button
                  type="button"
                  className="rp-scene-row"
                  disabled={!props}
                  onClick={() => props?.onGoTo(cena.slot)}
                >
                  <span className="rp-scene-thumb" aria-hidden="true">
                    {cena.thumb ? (
                      <img src={cena.thumb} alt="" draggable={false} />
                    ) : (
                      <Icon name="render" size={14} />
                    )}
                  </span>
                  <span className="rp-scene-info">
                    <span className="rp-scene-name">{cena.name?.trim() || `${t('rv_cenas_titulo')} ${cena.slot}`}</span>
                    <span className="rp-scene-meta">#{cena.slot}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="rp-scenes-video">
          <button
            type="button"
            className="rp-btn"
            disabled={!props || props.videoBlocked === true}
            onClick={() => props?.onGenerateVideo()}
          >
            <Icon name="film" size={13} />
            <span>{t('rv_video_generate')}</span>
          </button>
          {props && props.ffmpegAvailable === false ? (
            <p className="rp-warn-msg">{t('rv_video_missing_ffmpeg_hint')}</p>
          ) : null}
        </div>
      </div>
    </div>
  );
});
