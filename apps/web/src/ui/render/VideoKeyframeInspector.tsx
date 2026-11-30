import { memo, type ReactElement } from 'react';
import {
  RENDER_VIDEO_EASINGS,
  RENDER_VIDEO_LIMITS,
  type RenderVideoEasing,
  type RenderVideoKeyframe,
  type RenderVideoTransition,
} from '@hestia/model';
import type { SceneCamera } from '@hestia/plugin-api';
import { useT, type Dict } from '../../editor/i18n.ts';
import {
  atualizarDuracaoTrecho,
  duplicarKeyframe,
  removerKeyframe,
  reordenarKeyframe,
} from '../../render/video/interpolacao.ts';
import { Icon } from '../Icon.tsx';

const EASING_KEYS: Record<RenderVideoEasing, keyof Dict> = {
  'ease-in-out': 'rv_video_easing_in_out',
  'ease-in': 'rv_video_easing_in',
  'ease-out': 'rv_video_easing_out',
  linear: 'rv_video_easing_linear',
};

export interface VideoKeyframeInspectorProps {
  directKeyframes: readonly RenderVideoKeyframe[];
  selectedKf: RenderVideoKeyframe;
  selectedIdx: number;
  hourTrackEnabled: boolean;
  dofTrackEnabled: boolean;
  horaAtual: number;
  focoAtual: number;
  cameraAtual?: () => SceneCamera | null;
  onCommitKeyframes: (next: RenderVideoKeyframe[], selectId?: string | null) => void;
  onPreverFrame: (camera: SceneCamera, hour?: number, focusDistanceM?: number, apertureFStop?: number) => void;
}

/** Inspetor do ponto/trecho selecionado na linha do tempo de vídeo (`G-profissional`). */
export const VideoKeyframeInspector = memo(function VideoKeyframeInspector({
  directKeyframes,
  selectedKf,
  selectedIdx,
  hourTrackEnabled,
  dofTrackEnabled,
  horaAtual,
  focoAtual,
  cameraAtual,
  onCommitKeyframes,
  onPreverFrame,
}: VideoKeyframeInspectorProps): ReactElement {
  const { t } = useT();

  return (
    <div className="rv-tl-inspector" data-testid="video-keyframe-inspector">
      <div className="rv-tl-insp-title">
        <strong>{selectedKf.name ?? t('rv_video_keyframe_default', { n: String(selectedIdx + 1) })}</strong>
        {/* units-ok: tempo de video em segundos */}
        <span className="rv-tl-insp-time">{selectedKf.timeS.toFixed(2)}s</span>
      </div>

      <div className="rv-tl-insp-fields">
        {selectedIdx < directKeyframes.length - 1 ? (
          <label className="rv-video-field">
            <span>{t('rv_video_duration_s')}</span>
            <input
              type="number"
              min={RENDER_VIDEO_LIMITS.minDurationS}
              max={RENDER_VIDEO_LIMITS.maxDurationS}
              step={0.5}
              // units-ok: duracao de trecho em segundos para input type="number"
              value={Number((directKeyframes[selectedIdx + 1]!.timeS - selectedKf.timeS).toFixed(2))}
              onChange={(e) => {
                const dur = Number(e.target.value);
                if (Number.isFinite(dur) && dur >= 0.25) {
                  onCommitKeyframes(atualizarDuracaoTrecho(directKeyframes, selectedIdx, dur));
                }
              }}
            />
          </label>
        ) : null}

        <label className="rv-video-field">
          <span>{t('rv_video_easing')}</span>
          <select
            value={selectedKf.easing ?? 'ease-in-out'}
            onChange={(e) => {
              const easing = e.target.value as RenderVideoEasing;
              onCommitKeyframes(directKeyframes.map((k) => (k.id === selectedKf.id ? { ...k, easing } : k)));
            }}
          >
            {RENDER_VIDEO_EASINGS.map((ease) => (
              <option key={ease} value={ease}>
                {t(EASING_KEYS[ease])}
              </option>
            ))}
          </select>
        </label>

        <label className="rv-video-field">
          <span>{t('rv_video_transition')}</span>
          <select
            value={selectedKf.transition ?? 'smooth'}
            onChange={(e) => {
              const transition = e.target.value as RenderVideoTransition;
              onCommitKeyframes(directKeyframes.map((k) => (k.id === selectedKf.id ? { ...k, transition } : k)));
            }}
          >
            <option value="smooth">{t('rv_video_trans_smooth')}</option>
            <option value="cut">{t('rv_video_trans_cut')}</option>
            <option value="hold">{t('rv_video_trans_hold')}</option>
          </select>
        </label>

        {hourTrackEnabled ? (
          <label className="rv-video-field">
            <span>{t('rv_video_hour_label')}</span>
            <input
              type="number"
              min={0}
              max={24}
              step={0.25}
              // units-ok: hora decimal do dia para input type="number"
              value={Number((selectedKf.hour ?? horaAtual).toFixed(2))}
              onChange={(e) => {
                const h = Math.max(0, Math.min(24, Number(e.target.value) || 0));
                onCommitKeyframes(directKeyframes.map((k) => (k.id === selectedKf.id ? { ...k, hour: h } : k)));
              }}
            />
          </label>
        ) : null}

        {dofTrackEnabled ? (
          <label className="rv-video-field">
            <span>{t('rv_video_focus_m')}</span>
            <input
              type="number"
              min={0.1}
              max={1000}
              step={0.5}
              // units-ok: valor numerico de entrada de foco em metros para input type="number"
              value={Number((selectedKf.focusDistanceM ?? focoAtual).toFixed(1))}
              onChange={(e) => {
                const dist = Math.max(0.1, Math.min(1000, Number(e.target.value) || 1));
                onCommitKeyframes(
                  directKeyframes.map((k) => (k.id === selectedKf.id ? { ...k, focusDistanceM: dist } : k)),
                );
              }}
            />
          </label>
        ) : null}
      </div>

      <div className="rv-tl-insp-btns">
        <button
          type="button"
          className="rv-cenas-btn"
          title={t('rv_video_jump_to')}
          aria-label={t('rv_video_jump_to')}
          onClick={() =>
            onPreverFrame(
              selectedKf.camera,
              selectedKf.hour,
              selectedKf.focusDistanceM,
              selectedKf.apertureFStop,
            )
          }
        >
          <Icon name="targetJump" size={14} />
        </button>
        {cameraAtual ? (
          <button
            type="button"
            className="rv-cenas-btn"
            title={t('rv_video_update_keyframe')}
            aria-label={t('rv_video_update_keyframe')}
            onClick={() => {
              const cam = cameraAtual();
              if (!cam) return;
              onCommitKeyframes(
                directKeyframes.map((k) =>
                  k.id === selectedKf.id
                    ? {
                        ...k,
                        camera: {
                          projection: cam.projection,
                          position: { ...cam.position },
                          target: { ...cam.target },
                          up: { ...cam.up },
                          fovY: cam.fovY,
                          orthoHeight: cam.orthoHeight,
                          near: cam.near,
                          far: cam.far,
                        },
                        hour: horaAtual,
                      }
                    : k,
                ),
              );
            }}
          >
            <Icon name="cameraAdd" size={14} />
          </button>
        ) : null}
        <button
          type="button"
          className="rv-cenas-btn"
          disabled={selectedIdx <= 0}
          title={t('rv_video_move_left')}
          aria-label={t('rv_video_move_left')}
          onClick={() => onCommitKeyframes(reordenarKeyframe(directKeyframes, selectedIdx, selectedIdx - 1))}
        >
          ‹
        </button>
        <button
          type="button"
          className="rv-cenas-btn"
          disabled={selectedIdx >= directKeyframes.length - 1}
          title={t('rv_video_move_right')}
          aria-label={t('rv_video_move_right')}
          onClick={() => onCommitKeyframes(reordenarKeyframe(directKeyframes, selectedIdx, selectedIdx + 1))}
        >
          ›
        </button>
        <button
          type="button"
          className="rv-cenas-btn"
          title={t('rv_video_duplicate_keyframe')}
          aria-label={t('rv_video_duplicate_keyframe')}
          onClick={() => onCommitKeyframes(duplicarKeyframe(directKeyframes, selectedKf.id))}
        >
          <Icon name="duplicate" size={14} />
        </button>
        <button
          type="button"
          className="rv-cenas-btn"
          title={t('rv_video_delete_keyframe')}
          aria-label={t('rv_video_delete_keyframe')}
          onClick={() => {
            const next = removerKeyframe(directKeyframes, selectedKf.id);
            onCommitKeyframes(next, next[0]?.id ?? null);
          }}
        >
          <Icon name="trash" size={14} />
        </button>
      </div>
    </div>
  );
});
