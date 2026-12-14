import { memo, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import type { RenderCamera } from '@hestia/plugin-api';
import { useT } from '../../editor/i18n.ts';
import { amostrarCurvaCamera3D, deslocarPontoNoPlanoDaCamera, projetarPonto3D } from '../../render/video/cameraPath.ts';
import type { KeyframeVideo, Vec3 } from '../../render/video/interpolacao.ts';

export interface CameraPathOverlayProps {
  keyframes: readonly KeyframeVideo[];
  selectedKeyframeId?: string | null;
  cameraAtual: () => RenderCamera;
  width: number;
  height: number;
  onSelectKeyframe?: (id: string) => void;
  onJumpToKeyframe?: (kf: KeyframeVideo) => void;
  onMoveKeyframePosition?: (id: string, position: Vec3, commit: boolean) => void;
}

/**
 * Sobreposição 3D leve sobre o palco do render: desenha a trajetória curva da câmera e os
 * pontos-chave numerados, permitindo clicar, ir para o ponto e arrastar a posição na vista.
 */
export const CameraPathOverlay = memo(function CameraPathOverlay({
  keyframes,
  selectedKeyframeId,
  cameraAtual,
  width,
  height,
  onSelectKeyframe,
  onJumpToKeyframe,
  onMoveKeyframePosition,
}: CameraPathOverlayProps): ReactElement | null {
  const { t } = useT();
  const [camSnapshot, setCamSnapshot] = useState<RenderCamera>(() => cameraAtual());
  const dragRef = useRef<{ id: string; startX: number; startY: number; origPos: Vec3 } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || keyframes.length === 0) return;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;
    let lastSig = '';
    const check = (): void => {
      timerId = null;
      if (disposed || (typeof document !== 'undefined' && document.hidden)) return;
      const c = cameraAtual();
      // units-ok: chave de cache da camera para comparacao de quadro
      const sig = `${c.position.x.toFixed(2)},${c.position.y.toFixed(2)},${c.position.z.toFixed(2)}|${c.target.x.toFixed(2)},${c.target.y.toFixed(2)},${c.target.z.toFixed(2)}|${c.fovY.toFixed(3)}`;
      if (sig !== lastSig) {
        lastSig = sig;
        setCamSnapshot(c);
      }
      timerId = setTimeout(check, 120);
    };
    const onVis = (): void => {
      if (typeof document !== 'undefined' && document.hidden) {
        if (timerId !== null) {
          clearTimeout(timerId);
          timerId = null;
        }
      } else if (timerId === null && !disposed) {
        check();
      }
    };
    check();
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis);
    return () => {
      disposed = true;
      if (timerId !== null) clearTimeout(timerId);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVis);
    };
  }, [cameraAtual, keyframes.length]);

  if (keyframes.length === 0 || width <= 0 || height <= 0) return null;

  const curveSamples = amostrarCurvaCamera3D(keyframes, 12);
  const pathPoints = curveSamples
    .map((s) => projetarPonto3D(s.point, camSnapshot, width, height))
    .filter((p) => p.visible);

  // units-ok: coordenadas de tela SVG em pixels
  const polyline = pathPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  const onNodePointerDown = (e: ReactPointerEvent<SVGGElement>, kf: KeyframeVideo): void => {
    e.stopPropagation();
    const id = kf.id ?? `slot-${kf.slot}`;
    onSelectKeyframe?.(id);
    if (!onMoveKeyframePosition) return;
    dragRef.current = {
      id,
      startX: e.clientX,
      startY: e.clientY,
      origPos: { ...kf.camera.position },
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const onNodePointerMove = (e: ReactPointerEvent<SVGGElement>): void => {
    const drag = dragRef.current;
    if (!drag || !onMoveKeyframePosition) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const nextPos = deslocarPontoNoPlanoDaCamera(drag.origPos, dx, dy, camSnapshot, width, height);
    onMoveKeyframePosition(drag.id, nextPos, false);
  };

  const onNodePointerUp = (e: ReactPointerEvent<SVGGElement>): void => {
    const drag = dragRef.current;
    if (!drag || !onMoveKeyframePosition) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const nextPos = deslocarPontoNoPlanoDaCamera(drag.origPos, dx, dy, camSnapshot, width, height);
    dragRef.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    onMoveKeyframePosition(drag.id, nextPos, true);
  };

  return (
    // r12/FP-09: o desenho do caminho cobre a área — oclusor interino (marcador `data-sobre-render`).
    <svg
      className="rv-cam-path-overlay"
      data-sobre-render=""
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-label={t('rv_video_camera_path')}
    >
      {polyline ? <polyline className="rv-cam-path-line" points={polyline} /> : null}
      {keyframes.map((kf, idx) => {
        const proj = projetarPonto3D(kf.camera.position, camSnapshot, width, height);
        if (!proj.visible) return null;
        const id = kf.id ?? `slot-${kf.slot}`;
        const selected = selectedKeyframeId === id;
        const lookProj = projetarPonto3D(kf.camera.target, camSnapshot, width, height);
        return (
          <g
            key={id}
            className={`rv-cam-path-node${selected ? ' is-selected' : ''}`}
            // units-ok: coordenada SVG em pixels
            transform={`translate(${proj.x.toFixed(1)}, ${proj.y.toFixed(1)})`}
            role="button"
            tabIndex={0}
            aria-label={kf.name ?? t('rv_video_keyframe_default', { n: String(idx + 1) })}
            onPointerDown={(e) => onNodePointerDown(e, kf)}
            onPointerMove={onNodePointerMove}
            onPointerUp={onNodePointerUp}
            onDoubleClick={(e) => {
              e.stopPropagation();
              onJumpToKeyframe?.(kf);
            }}
          >
            {lookProj.visible ? (
              <line
                className="rv-cam-path-dir"
                x1={0}
                y1={0}
                x2={(lookProj.x - proj.x) * 0.15}
                y2={(lookProj.y - proj.y) * 0.15}
              />
            ) : null}
            <circle r={selected ? 11 : 9} className="rv-cam-path-dot" />
            <text y={3.5} textAnchor="middle" className="rv-cam-path-num">
              {idx + 1}
            </text>
          </g>
        );
      })}
    </svg>
  );
});
