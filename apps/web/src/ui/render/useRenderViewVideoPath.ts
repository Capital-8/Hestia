import { useCallback, useMemo, useState } from 'react';
import { DEFAULT_RENDER_VIDEO, renderOf, type ProjectRender, type RenderDeepPartial } from '@hestia/model';
import type { RenderCamera } from '@hestia/plugin-api';
import { editor } from '../../editor/controller.ts';
import { vistasDoProjeto } from '../../render/camera/vistas.ts';
import {
  converterCenasParaKeyframes,
  resolverKeyframesAtivos,
  type KeyframeVideo,
  type Vec3,
} from '../../render/video/interpolacao.ts';

/** Coordena a trajetória 3D da câmera no palco para o modo Vídeo do Render. */
export function useRenderViewVideoPath(opts: {
  render: ProjectRender;
  scenesStripOpen: boolean;
  scenesStripMode: 'scenes' | 'video';
  somenteLeitura: boolean;
  irParaCenaSuave: (camera: RenderCamera) => void;
  previaSettings: (patch: RenderDeepPartial<ProjectRender>) => void;
}) {
  const { render, scenesStripOpen, scenesStripMode, somenteLeitura, irParaCenaSuave, previaSettings } = opts;
  const [selectedVideoKfId, setSelectedVideoKfId] = useState<string | null>(null);
  const [dragVideoKfOverride, setDragVideoKfOverride] = useState<{ id: string; position: Vec3 } | null>(null);

  const activeVideoKeyframes = useMemo(() => {
    const base = resolverKeyframesAtivos(vistasDoProjeto(render.views), render.video ?? DEFAULT_RENDER_VIDEO);
    if (!dragVideoKfOverride) return base;
    return base.map((kf, idx) => {
      const id = kf.id ?? `slot-${idx + 1}`;
      if (id !== dragVideoKfOverride.id) return kf;
      return {
        ...kf,
        camera: { ...kf.camera, position: dragVideoKfOverride.position },
      };
    });
  }, [render.views, render.video, dragVideoKfOverride]);

  const onMoveVideoKeyframePosition = useCallback(
    (id: string, position: Vec3, commit: boolean): void => {
      if (somenteLeitura) return;
      if (!commit) {
        setDragVideoKfOverride({ id, position });
        return;
      }
      setDragVideoKfOverride(null);
      const curRender = renderOf(editor.project);
      const curVideo = curRender.video ?? DEFAULT_RENDER_VIDEO;
      const baseKfs =
        curVideo.keyframes && curVideo.keyframes.length > 0
          ? curVideo.keyframes
          : converterCenasParaKeyframes(vistasDoProjeto(curRender.views), 4);
      const nextKfs = baseKfs.map((kf, idx) => {
        const match = kf.id === id || `slot-${idx + 1}` === id;
        if (!match) return kf;
        return {
          ...kf,
          camera: { ...kf.camera, position },
        };
      });
      editor.store.exec({ type: 'setRender', patch: { video: { ...curVideo, keyframes: nextKfs } } }, 'rv_video_mode');
    },
    [somenteLeitura],
  );

  const onJumpToVideoKeyframe = useCallback(
    (kf: KeyframeVideo): void => {
      irParaCenaSuave(kf.camera);
      if (kf.hour !== undefined || kf.focusDistanceM !== undefined || kf.apertureFStop !== undefined) {
        previaSettings({
          ...(kf.hour !== undefined ? { atmosphere: { timeOfDay: kf.hour } } : {}),
          ...(kf.focusDistanceM !== undefined || kf.apertureFStop !== undefined
            ? {
                lens: {
                  dofEnabled: true,
                  ...(kf.focusDistanceM !== undefined ? { focusDistance: kf.focusDistanceM } : {}),
                  ...(kf.apertureFStop !== undefined ? { aperture: kf.apertureFStop } : {}),
                },
              }
            : {}),
        });
      }
    },
    [irParaCenaSuave, previaSettings],
  );

  const stageCameraPath = useMemo(() => {
    if (!scenesStripOpen || scenesStripMode !== 'video') return null;
    if (render.video?.showCameraPath === false || activeVideoKeyframes.length === 0) return null;
    return {
      keyframes: activeVideoKeyframes,
      selectedKeyframeId: selectedVideoKfId,
      onSelectKeyframe: setSelectedVideoKfId,
      onJumpToKeyframe: onJumpToVideoKeyframe,
      onMoveKeyframePosition: onMoveVideoKeyframePosition,
    };
  }, [
    scenesStripOpen,
    scenesStripMode,
    render.video?.showCameraPath,
    activeVideoKeyframes,
    selectedVideoKfId,
    onJumpToVideoKeyframe,
    onMoveVideoKeyframePosition,
  ]);

  return {
    selectedVideoKfId,
    setSelectedVideoKfId,
    stageCameraPath,
  };
}
