import type { GraphicsCategory } from '@hestia/model';
import type { PlanPaint } from '../plan/style.ts';
import type { Espessura, StrokeOp } from '../plan/types.ts';

/** Larguras de linha do corte e da elevação por categoria. `maxDepth` só é lido ao desenhar (a seção já está pronta). */
export function largurasDoCorte(paint: Record<GraphicsCategory, PlanPaint>, saved: boolean, maxDepth: () => number) {
  const cutWidth = (c: GraphicsCategory): Espessura => (saved ? paint[c].cut : { widthPx: 1 });
  const projWidth = (c: GraphicsCategory): Espessura => (saved ? paint[c].proj : { widthPx: 1 });
  const openingEdge = (c: GraphicsCategory, cut: boolean): Espessura => (saved ? (cut ? paint[c].cut : paint[c].proj) : { widthPx: cut ? 1.6 : 1.2 });
  const symbolWidth = (c: GraphicsCategory): Espessura => (saved ? paint[c].proj : { widthPx: 1 });
  /**
   * Espessura de um traço já com o peso de papel: `widthPx` é o valor do zoom de montagem (prancha, prévia, CPU) e `papel`
   * deixa a GPU (e o `larguraEmPx` do Canvas2D) aplicar o zoom corrente. Sem `papel`, o `zoomMin`/a largura antigos valem.
   */
  const strokeWidth = (e: Espessura): Pick<StrokeOp, 'widthPx' | 'papel'> => (e.papel ? { widthPx: e.widthPx, papel: e.papel } : { widthPx: e.widthPx });
  /**
   * Peso de linha por proximidade (hierarquia clássica de elevação): o que está junto ao plano leva a linha mais forte e o que está
   * no fundo a mais fraca; o contorno externo da obra (2,2 px) continua o mais pesado. `depth` é a distância ao plano de corte.
   */
  const NEAR_K = 1.6;
  const FAR_K = 0.55;
  // Com a tabela de penas o valor digitado é o que sai: a proximidade não engrossa nem afina a linha.
  const tabela = paint.wall.pen !== undefined;
  const byProximity = (e: Espessura, depth: number): Espessura => {
    if (tabela) return e;
    const k = NEAR_K - (NEAR_K - FAR_K) * Math.min(1, Math.max(0, depth / maxDepth()));
    return e.papel ? { widthPx: e.widthPx * k, papel: { ...e.papel, mm: e.papel.mm * k } } : { widthPx: e.widthPx * k };
  };
  return { cutWidth, projWidth, openingEdge, symbolWidth, strokeWidth, byProximity, tabela };
}
