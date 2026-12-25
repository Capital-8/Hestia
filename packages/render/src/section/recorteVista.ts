import { recortarPolilinhaX, type SectionResult } from '@hestia/engine';
import type { Id, SectionView } from '@hestia/model';
import type { FillOp, PlanTheme, StrokeOp } from '../plan/types.ts';
import type { Viewport } from '../viewport.ts';
import { recortarAbaixoDoPerfil, type OpsTerrenoElevacao } from './terreno.ts';

/**
 * Recorte de fim de lista da vista: na elevação, a linha do terreno junto à fachada fica na frente e tudo abaixo dela
 * (fundação, estacas, solo) some; no corte, o que passa do limite inferior de 8 mm é cortado e cada estaca ganha a
 * linha de interrupção só na própria largura (nada gravado como anotação no modelo).
 */
export function recortarVistaDoCorte(dados: {
  elevacao: boolean;
  terrenoElevacao: OpsTerrenoElevacao | null;
  section: SectionResult;
  view?: SectionView;
  viewport: Viewport;
  fills: FillOp[];
  strokes: StrokeOp[];
  theme: PlanTheme;
  pesoTraco: Pick<StrokeOp, 'widthPx' | 'papel'>;
  escala: number;
  /** Saída para a folha: só nela a janela tem limite inferior (na tela o desenho segue a navegação). */
  folha: boolean;
  /** Operações que ficam inteiras (marcadores de nível). */
  manter: ReadonlySet<FillOp | StrokeOp>;
}): void {
  const { elevacao, terrenoElevacao, section: s, view, viewport, fills, strokes, theme, pesoTraco, escala, folha, manter } = dados;
  if (elevacao && terrenoElevacao && terrenoElevacao.topos.length > 0) {
    recortarAbaixoDoPerfil(fills, strokes, terrenoElevacao.topos, manter);
    const xMin = viewport.cx - viewport.width / (2 * viewport.zoom);
    const xMax = viewport.cx + viewport.width / (2 * viewport.zoom);
    for (const st of terrenoElevacao.strokes) {
      for (const parte of recortarPolilinhaX(st.pts, st.closed === true, xMin, xMax)) {
        strokes.push({ ...st, pts: parte.pts, closed: parte.closed });
      }
    }
    return;
  }
  if (!folha || view?.kind !== 'section' || !s.plano || viewport.height <= 0 || viewport.zoom <= 0) return;
  const zMinVista = viewport.cy - viewport.height / (2 * viewport.zoom);
  // Só há o que cortar quando o desenho passa da janela; o que cabe nela sai inteiro, como na tela.
  const passa = (pts: ReadonlyArray<{ y: number }>): boolean => pts.some((q) => q.y < zMinVista - 1e-6);
  if (!strokes.some((st) => !manter.has(st) && passa(st.pts)) && !fills.some((f) => !manter.has(f) && f.polygons.some((poly) => poly.some(passa)))) return;
  const zLimite = zMinVista + (8 * (Number.isFinite(escala) && escala > 0 ? escala : 100)) / 1000;
  recortarAbaixoDoPerfil(fills, strokes, [[{ x: -1e6, y: zLimite }, { x: 1e6, y: zLimite }]], manter);
  const larguras = new Map<Id, { minX: number; maxX: number; minY: number; maxY: number }>();
  for (const r of s.cut) {
    for (const part of r.parts ?? []) {
      const pileId = part.origin.pileId;
      if (pileId === undefined) continue;
      for (const poly of part.polygons) {
        for (const ring of poly) {
          for (const q of ring) {
            const cur = larguras.get(pileId) ?? { minX: q.x, maxX: q.x, minY: q.y, maxY: q.y };
            cur.minX = Math.min(cur.minX, q.x); cur.maxX = Math.max(cur.maxX, q.x);
            cur.minY = Math.min(cur.minY, q.y); cur.maxY = Math.max(cur.maxY, q.y);
            larguras.set(pileId, cur);
          }
        }
      }
    }
  }
  const amp = 400 / viewport.zoom;
  for (const l of larguras.values()) {
    if (!(l.minY < zLimite - 1e-6 && l.maxY > zLimite + 1e-6)) continue;
    const w = l.maxX - l.minX;
    if (w <= 1e-6) continue;
    strokes.push({
      pts: [{ x: l.minX, y: zLimite + amp }, { x: l.minX + w / 2, y: zLimite - amp }, { x: l.maxX, y: zLimite + amp }],
      closed: false,
      ...pesoTraco,
      color: theme.ink,
      alpha: 1,
    });
  }
}
