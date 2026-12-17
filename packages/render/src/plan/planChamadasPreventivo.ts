import type { DesenhoChamadaPreventivo } from '@hestia/model';
import type { FillOp, LabelOp, PlanTheme, StrokeOp } from './types.ts';

/*
 * Chamada numerada dos itens do preventivo na planta: converte o desenho puro do modelo (círculo, traço, número e
 * anotação de emergência) nas operações do render. Mesmo caminho das placas (`planPlacas.ts`).
 */

const paraVec = (pt: [number, number]): { x: number; y: number } => ({ x: pt[0], y: pt[1] });

export function chamadaPreventivoEmPlanta(
  desenho: DesenhoChamadaPreventivo,
  opcoes: { escala: number; theme: PlanTheme },
): { fills: FillOp[]; strokes: StrokeOp[]; labels: LabelOp[] } {
  const escala = opcoes.escala > 0 ? opcoes.escala : 100;
  const fills: FillOp[] = desenho.fills.map((f) => ({
    polygons: [[f.anel.map(paraVec)]],
    color: f.cor,
    alpha: 1,
  }));
  const strokes: StrokeOp[] = desenho.strokes.map((s) => ({
    pts: s.pts.map(paraVec),
    closed: s.fechado,
    widthPx: 1,
    papel: { mm: s.pesoMm, escala },
    color: s.cor,
    alpha: 1,
  }));
  const labels: LabelOp[] = desenho.texts.map((t) => ({
    at: paraVec(t.at),
    text: t.texto,
    color: t.cor,
    ...(t.centro ? { center: true } : {}),
    papel: { escala, fontMm: t.fonteMm },
  }));
  return { fills, strokes, labels };
}
