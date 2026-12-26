import { isComponent, isWall, disciplineOfElement, type Project, type SheetViewSource } from '@hestia/model';

/*
 * Enquadramento da planta elétrica automática: a casa (paredes) e o que tem instalação, sem lote, terreno, piscina ou piso
 * externo, para ela sair em 1:50 sempre que couber na folha.
 */

/** Escala pedida para a planta elétrica automática; a folha desce de escala só se não couber. */
export const ESCALA_PLANTA_ELETRICA = 50;
const FOLGA_M = 0.4;

export function ehPlantaEletrica(p: Project, view: SheetViewSource): boolean {
  return view.kind === 'plan' && p.planViews?.find((x) => x.id === view.planId)?.discipline === 'eletrico';
}

/** Caixa (m) de paredes e pontos elétricos do pavimento; `null` sem nada disso. */
export function caixaDaPlantaEletrica(p: Project, levelId: string): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const pts: { x: number; y: number }[] = [];
  for (const e of Object.values(p.elements)) {
    if (isWall(e) && e.levelId === levelId) pts.push(e.a, e.b);
    else if (isComponent(e) && e.levelId === levelId && disciplineOfElement(e, p) === 'eletrico') pts.push({ x: e.x, y: e.y });
  }
  if (pts.length === 0) return null;
  const xs = pts.map((q) => q.x);
  const ys = pts.map((q) => q.y);
  return { minX: Math.min(...xs) - FOLGA_M, minY: Math.min(...ys) - FOLGA_M, maxX: Math.max(...xs) + FOLGA_M, maxY: Math.max(...ys) + FOLGA_M };
}
