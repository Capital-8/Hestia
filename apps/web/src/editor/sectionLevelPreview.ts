import type { SectionResult } from '@hestia/engine';
import { sectionLevelHighlightOps, sectionLevelTip, worldToScreen, type StrokeOp, type Viewport } from '@hestia/render';
import type { Id, SectionLevelExtent, SectionLevelHead } from '@hestia/model';

/**
 * Prévia barata do arrasto do nível no corte/elevação. O desenho base (cortes, hachuras, cotas...) fica como está: o
 * arrasto só desloca o realce da linha e da cabeça (poucos traços) e o rótulo da cota nova. Nada aqui monta a lista do corte
 * nem recalcula o `SectionResult`, que é o que custaria caro a cada movimento do mouse.
 */

export interface SectionLevelDragPreviewInput {
  result: Pick<SectionResult, 'length' | 'levels'>;
  extents: Readonly<Record<Id, SectionLevelExtent>> | undefined;
  heads: Readonly<Record<Id, SectionLevelHead>> | undefined;
  levelId: Id;
  /** Cota da prévia (m). */
  z: number;
  scale: number;
  zoom: number;
  color: string;
  /** Texto do rótulo: nome do nível e a cota nova já formatada. */
  text: string;
}

export interface SectionLevelDragPreview {
  strokes: StrokeOp[];
  /** Rótulo da cota nova: ponto do mundo (a ponta da cabeça na cota nova) e texto. */
  chip: { at: { x: number; y: number }; text: string };
}

/** Realce do nível na cota da prévia (linha, símbolo e alças) e o rótulo, só com o `SectionResult` já calculado. */
export function sectionLevelDragPreview(i: SectionLevelDragPreviewInput): SectionLevelDragPreview {
  return {
    strokes: sectionLevelHighlightOps(i.result, i.extents, i.levelId, i.scale, i.color, { zOverride: i.z, heads: i.heads, zoom: i.zoom }),
    chip: { at: sectionLevelTip(i.result.length, i.extents, i.heads, i.levelId, i.z), text: i.text },
  };
}

/** `transform` CSS do rótulo da cota na tela: acima e à direita do símbolo (âncora no canto inferior esquerdo do texto). */
export function levelChipTransform(v: Viewport, at: { x: number; y: number }): string {
  const s = worldToScreen(v, at);
  return `translate3d(${s.x + 14}px, ${s.y - 10}px, 0) translate(0, -100%)`;
}
