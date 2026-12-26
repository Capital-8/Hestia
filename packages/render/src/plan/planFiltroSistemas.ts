import { efeitosDoFiltro, filtroDaVista, pegadaDoComponente } from '@hestia/engine';
import { isComponent, planOf, type Id, type Project } from '@hestia/model';
import type { FillOp, StrokeOp } from './types.ts';

/*
 * Cor por sistema na planta (ficha M60): o filtro de sistemas da planta pode dar uma cor a um sistema ou circuito. Cada
 * componente com cor ganha um véu e um contorno nessa cor, por cima do desenho normal (mesmo molde de `planCircuitos.ts`).
 * Sem filtro ou sem cor nenhuma não gera nada. A cor do filtro vale só nesta planta: as outras vistas seguem com a cor padrão.
 */
export function destaquesDeFiltroSistemas(p: Project, levelId: Id, planId: Id | undefined, hidden: ReadonlySet<Id> | undefined): { fills: FillOp[]; strokes: StrokeOp[] } {
  const fills: FillOp[] = [];
  const strokes: StrokeOp[] = [];
  const filtro = filtroDaVista(p, { tipo: 'planta', nivelId: levelId, plantaId: planId ?? null });
  if (!filtro) return { fills, strokes };
  const { cores } = efeitosDoFiltro(p, filtro, planOf(p, levelId, planId).discipline === 'preventivo' ? { plantaPreventivo: true } : undefined);
  for (const [id, cor] of cores) {
    const e = p.elements[id];
    if (!isComponent(e) || e.levelId !== levelId || hidden?.has(id)) continue;
    const pegada = pegadaDoComponente(p, e);
    if (pegada.length === 0) continue;
    fills.push({ polygons: pegada, color: cor, alpha: 0.35 });
    for (const poly of pegada) for (const ring of poly) strokes.push({ pts: ring, closed: true, widthPx: 2.5, color: cor, alpha: 1 });
  }
  return { fills, strokes };
}
