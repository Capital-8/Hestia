import { memo, useEffect, useMemo, useState, type ReactElement } from 'react';
import { hachuraSimplificada, type ViewportParts } from '@hestia/render';
import type { SheetCamera, SheetSize } from './sheetCamera.ts';
import type { PaperBox } from './sheetSelection.ts';
import { criarConstrutorLayerStrings, GroupContent, layerStrings, n, temLayerStrings } from './SheetGroupContent.tsx';
import { fatiasDoGrupoSvg, FatiaSvgContent } from './sheetSvgSlices.tsx';

/** Acima deste número de primitivos, `LayerStrings` é preparado em fatias de 8 ms antes de montar o `<svg>` completo. */
const LIMITE_PROGRESSIVO_SVG = 500;

/** A troca entre linhas de hachura e cor média só muda de estado ao cruzar o período mínimo em pixels. */
function hachurasMudamDeEstado(g: Pick<ViewportParts, 'hachuras'>, z0: number, z1: number): boolean {
  if (z0 === z1 || !g.hachuras || g.hachuras.length === 0) return false;
  for (const x of g.hachuras) if (hachuraSimplificada(x.pitchMm, z0) !== hachuraSimplificada(x.pitchMm, z1)) return true;
  return false;
}

/** Conteúdo vetorial de uma camada (na coordenada do cache). Só é refeito quando o desenho da vista muda. */
const LayerBody = memo(function LayerBody({ vpId, g, h, zoomPxPorMm }: { vpId: string; g: ViewportParts; h: number; zoomPxPorMm: number }): ReactElement {
  return (
    <g data-vp-layer={vpId} data-vp-ready="1" data-vp-paths={g.paths.length}>
      <GroupContent g={g} h={h} zoomPxPorMm={zoomPxPorMm} />
    </g>
  );
}, (prev, next) => prev.vpId === next.vpId && prev.g === next.g && prev.h === next.h && !hachurasMudamDeEstado(next.g, prev.zoomPxPorMm, next.zoomPxPorMm));

/** Acima desta área (px²) a camada deixa de ser promovida (não vale guardar um bitmap tão grande). */
const MAX_PROMOTED_PX2 = 6e6;

/**
 * Uma camada da folha (uma vista, ou a moldura e o carimbo): sempre `<svg>` vetorial fiel ao modelo (nitidez,
 * espessura e quantidade de linhas idênticas à exportação). Para vistas grandes, prepara `LayerStrings` em fatias de
 * até 8 ms/quadro e monta o `<svg>` em fatias empilhadas (1 por quadro), eliminando pausas longas sem degradar o desenho.
 */
export function ViewportLayer({
  vpId,
  parts,
  box,
  shift,
  offset,
  clip,
  move,
  H,
  camera,
  view,
  base,
  ocultarAtePronto = false,
}: {
  vpId: string;
  parts: ViewportParts;
  box: PaperBox;
  shift: { x: number; y: number };
  offset: { x: number; y: number };
  clip: boolean;
  /** Deslocamento do preview de arraste, em mm de papel (move moldura e conteúdo juntos). */
  move: { x: number; y: number } | null;
  H: number;
  camera: SheetCamera;
  view: SheetSize;
  base: number;
  /** Quando verdadeiro (vista 3D), mantém as fatias ocultas até todas estarem montadas (nada parcial na tela). */
  ocultarAtePronto?: boolean;
}): ReactElement {
  const mv = move ?? { x: 0, y: 0 };
  const z = camera.zoom;
  const sx = view.w / 2 + (box.x + mv.x - camera.cx) * z;
  const sy = view.h / 2 - (box.y + box.h + mv.y - camera.cy) * z;
  const pxW = Math.max(1, box.w * base);
  const pxH = Math.max(1, box.h * base);
  const totalPrims = parts.fills.length + parts.paths.length;
  const precisaPreparar = totalPrims > LIMITE_PROGRESSIVO_SVG && !temLayerStrings(parts, H);
  const [prontoRev, setProntoRev] = useState(0);

  useEffect(() => {
    if (!precisaPreparar) return;
    const construtor = criarConstrutorLayerStrings(parts, H);
    let raf = 0;
    let cancelado = false;
    const passo = (): void => {
      if (cancelado) return;
      if (construtor.avancar(6)) raf = requestAnimationFrame(passo);
      else setProntoRev((r) => r + 1);
    };
    raf = requestAnimationFrame(passo);
    return () => {
      cancelado = true;
      if (raf) cancelAnimationFrame(raf);
    };
  }, [parts, H, precisaPreparar]);

  const stringsProntas = totalPrims <= LIMITE_PROGRESSIVO_SVG || temLayerStrings(parts, H);
  const fatias = useMemo(() => {
    if (prontoRev < 0 || !stringsProntas || totalPrims <= LIMITE_PROGRESSIVO_SVG) return null;
    const st = layerStrings(parts, H);
    return fatiasDoGrupoSvg(st, parts, camera.zoom);
  }, [prontoRev, stringsProntas, totalPrims, parts, H, camera.zoom]);

  const usarEmpilhado = fatias !== null && fatias.length > 1;
  const [montadasState, setMontadasState] = useState<{ parts: ViewportParts; h: number; n: number }>({ parts, h: H, n: 1 });
  const montadas = montadasState.parts === parts && montadasState.h === H ? montadasState.n : 1;

  useEffect(() => {
    if (!usarEmpilhado || !fatias) return;
    if (montadas >= fatias.length) return;
    const raf = requestAnimationFrame(() => {
      setMontadasState({ parts, h: H, n: montadas + 1 });
    });
    return () => cancelAnimationFrame(raf);
  }, [usarEmpilhado, fatias, montadas, parts, H]);

  const prontoFinal = stringsProntas && (!usarEmpilhado || (fatias !== null && montadas >= fatias.length));
  // Promove fatias individuais somente enquanto montam (evita re-rasterização O(N²)); ao concluir, volta à camada única da base.
  const promoverFatias = !prontoFinal && usarEmpilhado && fatias !== null && pxW * pxH * fatias.length <= MAX_PROMOTED_PX2 * 2;
  const vb = `${n(box.x - shift.x - offset.x)} ${n(H - box.y - box.h + shift.y + offset.y)} ${n(box.w)} ${n(box.h)}`;
  const estiloSvg = {
    position: 'absolute' as const,
    left: 0,
    top: 0,
    width: '100%',
    height: '100%',
    display: 'block',
    overflow: clip ? 'hidden' : 'visible',
    ...(promoverFatias ? { contain: 'strict' as const, willChange: 'transform' as const } : { willChange: 'auto' as const }),
  };

  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: pxW,
        height: pxH,
        transform: `translate(${n(sx)}px, ${n(sy)}px) scale(${n(z / base)})`,
        transformOrigin: '0 0',
        willChange: (!usarEmpilhado || prontoFinal) && pxW * pxH <= MAX_PROMOTED_PX2 ? 'transform' : 'auto',
        opacity: ocultarAtePronto && !prontoFinal ? 0.001 : 1,
        pointerEvents: 'none',
      }}
    >
      {usarEmpilhado && fatias ? (
        <div
          data-vp-layer={vpId}
          data-vp-ready={prontoFinal ? '1' : '0'}
          data-vp-paths={parts.paths.length}
          style={{ position: 'relative', width: '100%', height: '100%', pointerEvents: 'none' }}
        >
          {fatias.slice(0, montadas).map((fatia, i) => (
            <svg key={i} viewBox={vb} width="100%" height="100%" style={estiloSvg} preserveAspectRatio="none" pointerEvents="none">
              <FatiaSvgContent fatia={fatia} h={H} />
            </svg>
          ))}
        </div>
      ) : (
        <svg viewBox={vb} width="100%" height="100%" style={{ display: 'block', overflow: clip ? 'hidden' : 'visible' }} preserveAspectRatio="none" pointerEvents="none">
          {stringsProntas ? (
            <LayerBody vpId={vpId} g={parts} h={H} zoomPxPorMm={camera.zoom} />
          ) : (
            <g data-vp-layer={vpId} data-vp-ready="0" data-vp-paths={parts.paths.length} />
          )}
        </svg>
      )}
    </div>
  );
}

/** Razão máxima/mínima entre o zoom corrente e o de referência antes de rasterizar de novo na hora (evita bitmaps enormes ou borrados). */
const MAX_STRETCH = 2;
const MIN_STRETCH = 0.4;
/** Zoom de referência das camadas: acompanha o zoom da câmera só depois de ele parar (refino nítido ao fim do gesto). */
export const REFINE_DELAY_MS = 140;
export function useRefinedZoom(zoom: number): number {
  const [base, setBase] = useState(zoom);
  const ratio = zoom / base;
  // Zoom muito longe do raster atual: refina já (setState na renderização: o React repete a renderização sem passar pelo DOM).
  if (ratio > MAX_STRETCH || ratio < MIN_STRETCH) setBase(zoom);
  useEffect(() => {
    if (zoom === base) return;
    const id = window.setTimeout(() => setBase(zoom), REFINE_DELAY_MS);
    return () => window.clearTimeout(id);
  }, [zoom, base]);
  return ratio > MAX_STRETCH || ratio < MIN_STRETCH ? zoom : base;
}
