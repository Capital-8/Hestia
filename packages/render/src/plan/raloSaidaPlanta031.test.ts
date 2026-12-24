import { describe, expect, it } from 'vitest';
import { ligacoesDoComponenteNoMundo, resolverComponente } from '@hestia/engine';
import { createEmptyProject, familiaDaBiblioteca, ProjectStore, type Component } from '@hestia/model';
import { componentsPlanOps } from './planComponents.ts';
import { LIGHT } from './types.ts';

/* Ficha hidro-031: na planta a boca de saída da caixa sifonada faz parte do contorno, onde o tubo encosta. */
describe('planta: saída da caixa sifonada', () => {
  it('a ponta do tubo ligado à saída encosta no contorno da peça, em qualquer giro', () => {
    for (const rotation of [0, -Math.PI / 2]) {
      const store = new ProjectStore(createEmptyProject('ralo'));
      const lv = store.project.levels[0]!.id;
      const f = familiaDaBiblioteca('fam_ralo_sifonado')!;
      store.exec({ type: 'upsertFamily', family: structuredClone(f) });
      const tipo = f.tipos.find((t) => t.id === f.tipoPadrao)!;
      const ralo: Component = { id: 'r1', kind: 'component', familyId: f.id, typeId: tipo.id, levelId: lv, order: 1, x: 2, y: 2, z: 0, rotation, mirrored: false, mark: 'R1', values: { ...tipo.valores } };
      store.exec({ type: 'addComponent', component: ralo });
      const boca = ligacoesDoComponenteNoMundo(resolverComponente(store.project, ralo), ralo).find((l) => l.id === 'saida')!.posicaoMundo;
      const ops = componentsPlanOps(store.project, lv, LIGHT, undefined);
      let menor = Infinity;
      for (const s of ops.strokes) {
        const pts = s.closed ? [...s.pts, s.pts[0]!] : s.pts;
        for (let i = 0; i + 1 < pts.length; i++) {
          const a = pts[i]!;
          const b = pts[i + 1]!;
          const [dx, dy] = [b.x - a.x, b.y - a.y];
          const t = Math.max(0, Math.min(1, ((boca[0] - a.x) * dx + (boca[1] - a.y) * dy) / (dx * dx + dy * dy || 1)));
          menor = Math.min(menor, Math.hypot(a.x + dx * t - boca[0], a.y + dy * t - boca[1]));
        }
      }
      expect(menor).toBeLessThan(0.002);
    }
  });
});
