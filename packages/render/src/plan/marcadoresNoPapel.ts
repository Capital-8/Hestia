import { SHEET_PX_PER_MM } from '../sheet/convert.ts';
import type { StrokeOp } from './types.ts';

/** Pontos da folha por pixel de tela de um marcador que também vale no papel (96 pixels por polegada). */
const PONTOS_POR_PIXEL_NO_PAPEL = (SHEET_PX_PER_MM * 25.4) / 96;

/** `resolverZoom` divide o marcador pelo zoom da folha (pontos por metro): sem isto ele sai microscópico no papel. */
export function marcadoresNoPapel(strokes: StrokeOp[]): StrokeOp[] {
  return strokes.map((s) => (s.marcadorNoPapel && s.deslocamentoPx
    ? { ...s, deslocamentoPx: s.deslocamentoPx.map((d) => ({ x: d.x * PONTOS_POR_PIXEL_NO_PAPEL, y: d.y * PONTOS_POR_PIXEL_NO_PAPEL })) }
    : s));
}
