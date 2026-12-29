import type { MultiPolygon } from '@hestia/geom';
import { divisaCabeNoPapel, espessuraDoPoligono, type GraphicsCategory } from '@hestia/model';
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

/** Menor traço que ainda imprime (mm): piso das linhas afinadas. */
export const PISO_AFINADA_MM = 0.09;

/** Linha afinada para caber: `afinadaDe` guarda a pena definida, para a conferência na folha saber de que linha ela é. */
export type LinhaAfinada = Espessura & { afinadaDe?: Espessura };

export const afinada = (e: Espessura & { papel: NonNullable<Espessura['papel']> }, mm: number): LinhaAfinada => ({ widthPx: (e.widthPx * mm) / e.papel.mm, papel: { ...e.papel, mm }, afinadaDe: e });

/**
 * Linha de uma divisa de dentro da esquadria cortada (folha, vidro): se a peça é mais estreita no papel que duas linhas, o
 * traço afina para um quarto da largura dela, nunca abaixo do piso. `null` = nem o piso cabe e a peça não leva contorno.
 * Sem isso as folhas lado a lado de uma janela de correr saem num bloco preto.
 */
export function linhaQueCabe(e: Espessura, polygons: MultiPolygon, scale: number): LinhaAfinada | null {
  const papel = e.papel;
  if (!papel) return e;
  const largura = Math.min(...polygons.map(espessuraDoPoligono));
  if (divisaCabeNoPapel(largura, scale, papel.mm)) return e;
  if (!divisaCabeNoPapel(largura, scale, Math.min(papel.mm, PISO_AFINADA_MM))) return null;
  const mm = Math.min(papel.mm, Math.max(PISO_AFINADA_MM, (largura * 1000) / scale / 4));
  return mm === papel.mm ? e : afinada({ ...e, papel }, mm);
}

/** Todas as peças dentro da caixa do vão (folhas e vidro); o que sobressai (peitoril, alizar) é contorno de fora. */
export function dentroDoVao(peca: MultiPolygon, vao: MultiPolygon): boolean {
  const caixa = (m: MultiPolygon): [number, number, number, number] => {
    const q = m.flatMap((poly) => poly[0] ?? []);
    return [Math.min(...q.map((v) => v.x)), Math.min(...q.map((v) => v.y)), Math.max(...q.map((v) => v.x)), Math.max(...q.map((v) => v.y))];
  };
  const [a, b, c, d] = caixa(peca);
  const [x0, y0, x1, y1] = caixa(vao);
  return a >= x0 - 1e-3 && b >= y0 - 1e-3 && c <= x1 + 1e-3 && d <= y1 + 1e-3;
}

/** Eixo de uma peça comprida (o vidro que não cabe contornado): a linha do meio no sentido maior. */
export function eixoDaPeca(peca: MultiPolygon): Array<{ x: number; y: number }> {
  const q = peca.flatMap((poly) => poly[0] ?? []);
  const x0 = Math.min(...q.map((v) => v.x)), x1 = Math.max(...q.map((v) => v.x)), y0 = Math.min(...q.map((v) => v.y)), y1 = Math.max(...q.map((v) => v.y));
  return y1 - y0 >= x1 - x0 ? [{ x: (x0 + x1) / 2, y: y0 }, { x: (x0 + x1) / 2, y: y1 }] : [{ x: x0, y: (y0 + y1) / 2 }, { x: x1, y: (y0 + y1) / 2 }];
}
