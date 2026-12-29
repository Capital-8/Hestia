import { resolveRooms } from '@hestia/engine';
import { isWall, wallThicknessOf, type Id, type Project } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { cobre, oclusor, type Oclusor } from '../vegetacao/desenho2d/recorte.ts';

/**
 * O que, na planta de piso, está na frente de uma planta: as paredes do nível (cortadas) e, para a planta de fora, o
 * interior dos ambientes (a copa não apaga a casa). `silhuetas` são os contornos já resolvidos das paredes da vista.
 */
export function frenteDaVegetacao(p: Project, levelId: Id, hidden?: ReadonlySet<Id>, silhuetas: ReadonlyArray<ReadonlyArray<readonly Vec2[]>> | null = []): (at: Vec2) => Oclusor[] {
  let paredes: Oclusor[] | null = null;
  let ambientes: Oclusor[] | null = null;
  return (at) => {
    if (!paredes) {
      // `null`: as paredes não aparecem na vista, então não escondem nada.
      paredes = (silhuetas ?? []).map((s) => oclusor(s));
      for (const w of silhuetas === null ? [] : Object.values(p.elements)) {
        if (!isWall(w) || w.levelId !== levelId || hidden?.has(w.id)) continue;
        const dx = w.b.x - w.a.x;
        const dy = w.b.y - w.a.y;
        const l = Math.hypot(dx, dy);
        if (l < 1e-9) continue;
        const tipo = p.wallTypes[w.typeId];
        const meia = (tipo ? wallThicknessOf(tipo) : 0.15) / 2;
        const u = { x: (dx / l) * meia, y: (dy / l) * meia };
        paredes.push(oclusor([[
          { x: w.a.x - u.x + u.y, y: w.a.y - u.y - u.x },
          { x: w.b.x + u.x + u.y, y: w.b.y + u.y - u.x },
          { x: w.b.x + u.x - u.y, y: w.b.y + u.y + u.x },
          { x: w.a.x - u.x - u.y, y: w.a.y - u.y + u.x },
        ]]));
      }
      ambientes = resolveRooms(p, levelId).flatMap((r) => (r.polygon ? [oclusor(r.polygon)] : []));
    }
    return [...paredes, ...ambientes!.filter((a) => !cobre(a, at.x, at.y))];
  };
}
