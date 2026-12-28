import type { Vec2 } from '@hestia/geom';
import { isComponent, type Id, type Project } from '@hestia/model';
import { extremosDoTubo } from './tuboGeometria.ts';
import { meioDeTubo, type MeioDeTubo } from './tuboMeio.ts';

/** Meio de tubo ou eletroduto mais próximo do cursor na planta, entre todas as famílias do pavimento. */
export function meioDeTuboSobCursor(p: Project, at: Vec2, levelId: Id, tol: number, excluirCompId?: Id): MeioDeTubo | null {
  const fams = new Set<string>();
  for (const e of Object.values(p.elements)) {
    const cat = isComponent(e) ? p.componentFamilies?.[e.familyId]?.categoria : undefined;
    if (isComponent(e) && e.levelId === levelId && e.id !== excluirCompId && (cat === 'tubulacao' || cat === 'eletroduto') && extremosDoTubo(p, e)) fams.add(e.familyId);
  }
  let melhor: MeioDeTubo | null = null;
  let dMin = Infinity;
  for (const famId of fams) {
    const m = meioDeTubo(p, famId, at, 0, tol, tol, Infinity, excluirCompId);
    if (!m) continue;
    const d = Math.hypot(m.xyz[0] - at.x, m.xyz[1] - at.y);
    if (d < dMin) {
      dMin = d;
      melhor = m;
    }
  }
  return melhor;
}
