import { memo, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import {
  DEFAULT_RENDER_VIDEO,
  RENDER_VIDEO_EASINGS,
  RENDER_VIDEO_FPS,
  RENDER_VIDEO_LIMITS,
  RENDER_VIDEO_OUTPUT_FORMATS,
  type RenderSavedView,
  type RenderVideoEasing,
  type RenderVideoFps,
  type RenderVideoKeyframe,
  type RenderVideoOutputFormat,
  type RenderVideoQuality,
  type RenderVideoSettings,
  type RenderVideoTransition,
} from '@hestia/model';
import type { SceneCamera } from '@hestia/plugin-api';
import { useT, type Dict } from '../../editor/i18n.ts';
import {
  adicionarKeyframeDaCamera,
  atualizarDuracaoTrecho,
  converterCenasParaKeyframes,
  duplicarKeyframe,
  duracaoTotalKeyframes,
  estimarTempoExportacaoVideo,
  interpolarCameraEmTempo,
  moverTempoKeyframe,
  removerKeyframe,
  reordenarKeyframe,
  resolverKeyframesAtivos,
  type KeyframeVideo,
} from '../../render/video/interpolacao.ts';
import { Icon } from '../Icon.tsx';

export interface VideoTimelineProps {
  cenas: readonly RenderSavedView[];
  video: RenderVideoSettings;
  disabled?: boolean;
  ffmpegAvailable?: boolean;
  videoNotice?: string | null;
  cameraAtual?: () => SceneCamera | null;
  horaAtual?: number;
  focoAtual?: number;
  selectedKeyframeId?: string | null;
  onSelectKeyframe?: (id: string | null) => void;
  onChangeVideo: (next: RenderVideoSettings) => void;
  onPreverFrame: (camera: SceneCamera, hour?: number, focusDistanceM?: number, apertureFStop?: number) => void;
  onGerarVideo: () => void;
  onOpenOptionalComponents?: () => void;
  onDismissNotice?: () => void;
}

const EASING_KEYS: Record<RenderVideoEasing, keyof Dict> = {
  'ease-in-out': 'rv_video_easing_in_out',
  'ease-in': 'rv_video_easing_in',
  'ease-out': 'rv_video_easing_out',
  linear: 'rv_video_easing_linear',
};

function formatarTempoCurto(segundos: number): string {
  const s = Math.max(0, Math.round(segundos));
  const min = Math.floor(s / 60);
  const rem = s % 60;
  return min > 0 ? `${min}m ${String(rem).padStart(2, '0')}s` : `${rem}s`;
}

function formatarHoraDecimal(h: number | undefined): string {
  if (h === undefined || !Number.isFinite(h)) return '—';
  const norm = ((h % 24) + 24) % 24;
  const hh = Math.floor(norm);
  const mm = Math.round((norm - hh) * 60) % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/**
 * Linha do tempo profissional de vídeo (`G-profissional`, estilo Enscape/Lumion):
 * keyframes diretos da vista atual, arraste no tempo, easing por trecho, trilhas de hora do dia
 * e foco/DoF, conversão em 1 clique a partir das cenas salvas e exportação MP4/PNG com estimativa.
 */
export const VideoTimeline = memo(function VideoTimeline(props: VideoTimelineProps): ReactElement {
  const {
    cenas,
    video,
    disabled = false,
    ffmpegAvailable = false,
    videoNotice = null,
    cameraAtual,
    horaAtual = 14,
    focoAtual = 10,
    selectedKeyframeId: selectedProp,
    onSelectKeyframe,
    onChangeVideo,
    onPreverFrame,
    onGerarVideo,
    onOpenOptionalComponents,
    onDismissNotice,
  } = props;
  const { t } = useT();

  const keyframesResolvidos: KeyframeVideo[] = useMemo(
    () => resolverKeyframesAtivos(cenas, video),
    [cenas, video],
  );
  const duracaoTotal = useMemo(() => duracaoTotalKeyframes(keyframesResolvidos), [keyframesResolvidos]);
  const outputFormat: RenderVideoOutputFormat = video.outputFormat ?? 'mp4';
  const hourTrackEnabled = video.hourTrackEnabled !== false;
  const dofTrackEnabled = video.dofTrackEnabled === true;
  const showCameraPath = video.showCameraPath !== false;

  const estimativa = useMemo(
    () =>
      estimarTempoExportacaoVideo({
        width: video.width,
        height: video.height,
        fps: video.fps,
        durationS: duracaoTotal,
        quality: video.quality,
        samplesPerFrame: video.samplesPerFrame,
      }),
    [video.width, video.height, video.fps, duracaoTotal, video.quality, video.samplesPerFrame],
  );

  const [playing, setPlaying] = useState(false);
  const [cursorS, setCursorS] = useState(0);
  const [localSelectedId, setLocalSelectedId] = useState<string | null>(null);
  const selectedId = selectedProp !== undefined ? selectedProp : localSelectedId;
  const setSelectedId = (id: string | null): void => {
    setLocalSelectedId(id);
    onSelectKeyframe?.(id);
  };

  // Lista editável garantida de keyframes diretos (materializada no projeto ao editar a timeline).
  const directKeyframes: RenderVideoKeyframe[] = useMemo(() => {
    if (video.keyframes && video.keyframes.length > 0) return video.keyframes;
    return converterCenasParaKeyframes(cenas, 4);
  }, [video.keyframes, cenas]);

  const selectedIdx = useMemo(() => {
    if (directKeyframes.length === 0) return -1;
    if (selectedId) {
      const idx = directKeyframes.findIndex((k) => k.id === selectedId);
      if (idx >= 0) return idx;
    }
    return 0;
  }, [directKeyframes, selectedId]);
  const selectedKf = selectedIdx >= 0 ? directKeyframes[selectedIdx]! : null;

  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragInfoRef = useRef<{ id: string; startX: number; origTimeS: number; width: number } | null>(null);

  useEffect(() => {
    if (cursorS > duracaoTotal) setCursorS(0);
  }, [cursorS, duracaoTotal]);

  useEffect(() => {
    if (!playing || keyframesResolvidos.length < 2 || duracaoTotal <= 0) return;
    let last = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const dt = Math.max(0, (now - last) / 1000);
      last = now;
      setCursorS((prev) => {
        const next = prev + dt;
        const clamped = next >= duracaoTotal ? duracaoTotal : next;
        if (next >= duracaoTotal) setPlaying(false);
        const estado = interpolarCameraEmTempo(keyframesResolvidos, clamped);
        if (estado) onPreverFrame(estado.camera, estado.hour, estado.focusDistanceM, estado.apertureFStop);
        return clamped;
      });
    }, 33);
    return () => clearInterval(timer);
  }, [playing, keyframesResolvidos, duracaoTotal, onPreverFrame]);

  const buscarEmTempo = (tempoS: number): void => {
    const tClamp = Math.max(0, Math.min(duracaoTotal, tempoS));
    setCursorS(tClamp);
    const estado = interpolarCameraEmTempo(keyframesResolvidos, tClamp);
    if (estado) onPreverFrame(estado.camera, estado.hour, estado.focusDistanceM, estado.apertureFStop);
  };

  const commitKeyframes = (next: RenderVideoKeyframe[], selectId?: string | null): void => {
    onChangeVideo({ ...video, keyframes: next });
    if (selectId !== undefined) setSelectedId(selectId);
  };

  const handleAddFromView = (): void => {
    const cam = cameraAtual?.() ?? keyframesResolvidos[keyframesResolvidos.length - 1]?.camera;
    if (!cam) return;
    const nome = t('rv_video_keyframe_default', { n: String(directKeyframes.length + 1) });
    const next = adicionarKeyframeDaCamera(directKeyframes, cam, {
      name: nome,
      hour: horaAtual,
      ...(dofTrackEnabled ? { focusDistanceM: focoAtual, apertureFStop: 4.0 } : {}),
    });
    const added = next[next.length - 1];
    commitKeyframes(next, added?.id ?? null);
  };

  const handleImportScenes = (): void => {
    if (cenas.length === 0) return;
    const imported = converterCenasParaKeyframes(cenas, 4);
    commitKeyframes(imported, imported[0]?.id ?? null);
  };

  const startDragKey = (e: ReactPointerEvent<HTMLButtonElement>, kf: RenderVideoKeyframe): void => {
    e.stopPropagation();
    setSelectedId(kf.id);
    const width = Math.max(120, trackRef.current?.getBoundingClientRect().width ?? 360);
    dragInfoRef.current = { id: kf.id, startX: e.clientX, origTimeS: kf.timeS, width };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const moveDragKey = (e: ReactPointerEvent<HTMLButtonElement>): void => {
    const drag = dragInfoRef.current;
    if (!drag) return;
    const span = Math.max(4, duracaoTotal);
    const deltaS = ((e.clientX - drag.startX) / drag.width) * span;
    const next = moverTempoKeyframe(directKeyframes, drag.id, drag.origTimeS + deltaS);
    commitKeyframes(next);
  };

  const endDragKey = (e: ReactPointerEvent<HTMLButtonElement>): void => {
    if (!dragInfoRef.current) return;
    dragInfoRef.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };

  const resValue = `${video.width}x${video.height}`;
  const podeGerar = !disabled && keyframesResolvidos.length >= 2 && duracaoTotal > 0;
  const totalSpanDisplay = Math.max(0.25, duracaoTotal);

  return (
    <div className="rv-video-body rv-tl-root" data-testid="video-strip">
      {/* Barra superior: transporte, adicionar/importar, toggles de trilhas */}
      <div className="rv-tl-toolbar">
        <div className="rv-video-transport">
          <button
            type="button"
            id="rv-video-play"
            className="rv-cenas-btn"
            disabled={keyframesResolvidos.length < 2 || duracaoTotal <= 0}
            title={t(playing ? 'rv_video_pause_preview' : 'rv_video_play_preview')}
            aria-label={t(playing ? 'rv_video_pause_preview' : 'rv_video_play_preview')}
            onClick={() => {
              if (!playing && cursorS >= duracaoTotal) setCursorS(0);
              setPlaying((p) => !p);
            }}
          >
            <Icon name={playing ? 'pauseSmall' : 'playSmall'} size={14} />
          </button>
          <button
            type="button"
            id="rv-video-stop"
            className="rv-cenas-btn"
            disabled={keyframesResolvidos.length === 0}
            title={t('rv_video_stop_preview')}
            aria-label={t('rv_video_stop_preview')}
            onClick={() => {
              setPlaying(false);
              buscarEmTempo(0);
            }}
          >
            <Icon name="stop" size={14} />
          </button>
          <span className="rv-video-readout">
            {cursorS.toFixed(1)}s / {duracaoTotal.toFixed(1)}s · {estimativa.totalFrames} q
          </span>
        </div>

        <div className="rv-tl-actions">
          <button
            type="button"
            id="rv-video-add-kf"
            className="rv-cenas-btn rv-cenas-btn-primary"
            disabled={disabled && !cameraAtual}
            onClick={handleAddFromView}
            title={t('rv_video_add_keyframe')}
          >
            <Icon name="cameraAdd" size={14} />
            <span>{t('rv_video_add_keyframe')}</span>
          </button>
          {cenas.length > 0 ? (
            <button
              type="button"
              id="rv-video-import-scenes"
              className="rv-cenas-btn"
              onClick={handleImportScenes}
              title={t('rv_video_import_scenes')}
            >
              <Icon name="scenesImport" size={14} />
              <span>{t('rv_video_import_scenes')}</span>
            </button>
          ) : null}

          <button
            type="button"
            className="rv-cenas-btn"
            aria-pressed={showCameraPath}
            data-active={showCameraPath ? 'true' : undefined}
            title={t('rv_video_camera_path')}
            aria-label={t('rv_video_camera_path')}
            onClick={() => onChangeVideo({ ...video, showCameraPath: !showCameraPath })}
          >
            <Icon name="path3d" size={14} />
          </button>
          <button
            type="button"
            className="rv-cenas-btn"
            aria-pressed={hourTrackEnabled}
            data-active={hourTrackEnabled ? 'true' : undefined}
            title={t('rv_video_track_hour')}
            aria-label={t('rv_video_track_hour')}
            onClick={() => onChangeVideo({ ...video, hourTrackEnabled: !hourTrackEnabled })}
          >
            <Icon name="sunSmall" size={14} />
          </button>
          <button
            type="button"
            className="rv-cenas-btn"
            aria-pressed={dofTrackEnabled}
            data-active={dofTrackEnabled ? 'true' : undefined}
            title={t('rv_video_track_dof')}
            aria-label={t('rv_video_track_dof')}
            onClick={() => onChangeVideo({ ...video, dofTrackEnabled: !dofTrackEnabled })}
          >
            <Icon name="focus" size={14} />
          </button>
        </div>
      </div>

      {/* Linha do tempo com régua, trilha Câmera, trilha Hora e trilha Foco */}
      {keyframesResolvidos.length > 0 ? (
        <div className="rv-tl-wrap">
          <div className="rv-tl-ruler">
            <input
              type="range"
              id="rv-video-scrubber"
              className="rv-video-scrubber"
              min={0}
              max={totalSpanDisplay}
              step={0.05}
              value={Math.min(cursorS, totalSpanDisplay)}
              disabled={keyframesResolvidos.length === 0 || duracaoTotal <= 0}
              aria-label={t('rv_video_timeline')}
              onChange={(e) => buscarEmTempo(Number(e.target.value))}
            />
          </div>

          <div ref={trackRef} className="rv-tl-tracks">
            <div className="rv-tl-playhead" style={{ left: `${(cursorS / totalSpanDisplay) * 100}%` }} aria-hidden="true" />

            <div className="rv-tl-track" data-track="camera">
              <span className="rv-tl-track-label">{t('rv_video_track_camera')}</span>
              <div className="rv-tl-lane">
                {directKeyframes.map((kf, idx) => {
                  const pct = (kf.timeS / totalSpanDisplay) * 100;
                  const active = selectedKf?.id === kf.id;
                  const label = kf.name ?? t('rv_video_keyframe_default', { n: String(idx + 1) });
                  return (
                    <button
                      key={kf.id}
                      type="button"
                      className={`rv-tl-key${active ? ' is-selected' : ''}`}
                      style={{ left: `${Math.min(100, Math.max(0, pct))}%` }}
                      title={`${label} (${kf.timeS.toFixed(1)}s)`}
                      aria-label={`${label} (${kf.timeS.toFixed(1)}s)`}
                      aria-pressed={active}
                      onPointerDown={(e) => startDragKey(e, kf)}
                      onPointerMove={moveDragKey}
                      onPointerUp={endDragKey}
                      onClick={() => setSelectedId(kf.id)}
                      onDoubleClick={() =>
                        onPreverFrame(
                          kf.camera,
                          kf.hour,
                          kf.focusDistanceM,
                          kf.apertureFStop,
                        )
                      }
                    >
                      <span className="rv-tl-diamond" aria-hidden="true">{idx + 1}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {hourTrackEnabled ? (
              <div className="rv-tl-track" data-track="hour">
                <span className="rv-tl-track-label">{t('rv_video_track_hour')}</span>
                <div className="rv-tl-lane rv-tl-hour-lane">
                  {directKeyframes.map((kf) => {
                    const pct = (kf.timeS / totalSpanDisplay) * 100;
                    return (
                      <span
                        key={`${kf.id}-hr`}
                        className="rv-tl-hour-chip"
                        style={{ left: `${Math.min(96, Math.max(0, pct))}%` }}
                      >
                        {formatarHoraDecimal(kf.hour ?? horaAtual)}
                      </span>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {dofTrackEnabled ? (
              <div className="rv-tl-track" data-track="dof">
                <span className="rv-tl-track-label">{t('rv_video_track_dof')}</span>
                <div className="rv-tl-lane">
                  {directKeyframes.map((kf) => {
                    const pct = (kf.timeS / totalSpanDisplay) * 100;
                    const d = kf.focusDistanceM ?? focoAtual;
                    return (
                      <span
                        key={`${kf.id}-dof`}
                        className="rv-tl-hour-chip"
                        style={{ left: `${Math.min(96, Math.max(0, pct))}%` }}
                      >
                        {d.toFixed(1)}m
                      </span>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Inspetor do ponto/trecho selecionado */}
      {selectedKf ? (
        <div className="rv-tl-inspector" data-testid="video-keyframe-inspector">
          <div className="rv-tl-insp-title">
            <strong>{selectedKf.name ?? t('rv_video_keyframe_default', { n: String(selectedIdx + 1) })}</strong>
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
                  value={Number((directKeyframes[selectedIdx + 1]!.timeS - selectedKf.timeS).toFixed(2))}
                  onChange={(e) => {
                    const dur = Number(e.target.value);
                    if (Number.isFinite(dur) && dur >= 0.25) {
                      commitKeyframes(atualizarDuracaoTrecho(directKeyframes, selectedIdx, dur));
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
                  commitKeyframes(directKeyframes.map((k) => (k.id === selectedKf.id ? { ...k, easing } : k)));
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
                  commitKeyframes(directKeyframes.map((k) => (k.id === selectedKf.id ? { ...k, transition } : k)));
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
                  value={Number((selectedKf.hour ?? horaAtual).toFixed(2))}
                  onChange={(e) => {
                    const h = Math.max(0, Math.min(24, Number(e.target.value) || 0));
                    commitKeyframes(directKeyframes.map((k) => (k.id === selectedKf.id ? { ...k, hour: h } : k)));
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
                  value={Number((selectedKf.focusDistanceM ?? focoAtual).toFixed(1))}
                  onChange={(e) => {
                    const dist = Math.max(0.1, Math.min(1000, Number(e.target.value) || 1));
                    commitKeyframes(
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
                  commitKeyframes(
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
              onClick={() => commitKeyframes(reordenarKeyframe(directKeyframes, selectedIdx, selectedIdx - 1))}
            >
              ‹
            </button>
            <button
              type="button"
              className="rv-cenas-btn"
              disabled={selectedIdx >= directKeyframes.length - 1}
              title={t('rv_video_move_right')}
              aria-label={t('rv_video_move_right')}
              onClick={() => commitKeyframes(reordenarKeyframe(directKeyframes, selectedIdx, selectedIdx + 1))}
            >
              ›
            </button>
            <button
              type="button"
              className="rv-cenas-btn"
              title={t('rv_video_duplicate_keyframe')}
              aria-label={t('rv_video_duplicate_keyframe')}
              onClick={() => commitKeyframes(duplicarKeyframe(directKeyframes, selectedKf.id))}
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
                commitKeyframes(next, next[0]?.id ?? null);
              }}
            >
              <Icon name="trash" size={14} />
            </button>
          </div>
        </div>
      ) : null}

      {/* Barra de exportação + estimativa */}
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

        {estimativa.totalFrames > 0 ? (
          <span className="rv-tl-estimate">
            {t('rv_video_estimate', { time: formatarTempoCurto(estimativa.estimatedSeconds) })}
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

      {keyframesResolvidos.length < 2 ? <p className="rv-cenas-vazia">{t('rv_video_need_scenes')}</p> : null}
    </div>
  );
});
