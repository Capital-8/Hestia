import { describe, expect, it } from 'vitest';
import { buildOpeningModel, frameOfWall, levelFrames, openingGeometry, openingPlanWorldPaths } from '@hestia/engine';
import { ProjectStore, createEmptyProject, makeWall, type Layer, type Opening, type Wall } from '@hestia/model';
import { simboloNaCotaDoCorte } from './tiltOps.ts';

/** 0.3.0: na planta, o símbolo de porta e de janela em parede curva E inclinada acompanha o corte (z·tanθ ao longo da normal do vão). */
const camada: Layer = { function: 'structure', materialId: 'mat_concreto', thickness: 0.2, wraps: false };

function montar(sag: number, tilt: number) {
  const base = createEmptyProject();
  base.wallTypes.wt_t = { ...base.wallTypes.wt_alv14!, id: 'wt_t', name: 'T', code: 'T', layers: [camada] };
  const s = new ProjectStore(base);
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w', typeId: 'wt_t', levelId: 'lv_0', height: 3, a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, sag, tilt }) as Wall });
  const o = (id: string, kind: 'door' | 'window', typeId: string, offset: number): Opening => ({ id, kind, typeId, hostId: 'w', offset, flipHand: false, flipFacing: false, sillOverride: null, mark: '' });
  s.exec({ type: 'addOpening', opening: o('d', 'door', 'ot_p80', 1.5) });
  s.exec({ type: 'addOpening', opening: o('j', 'window', 'ot_j120', 4.5) });
  const p = s.project;
  const f = levelFrames(p, 'lv_0').find((x) => x.wall.id === 'w')!;
  return { p, g: (id: string) => openingGeometry(p, p.elements[id] as Opening, f) };
}

describe('planta: esquadrias em parede curva e inclinada', () => {
  it.each([[1.5, 15], [-1.5, -15], [1, 10]])('sag %f / tilt %f: o símbolo de porta e de janela desloca z·tanθ na normal do vão', (sag, tilt) => {
    const { g } = montar(sag, tilt);
    for (const [id, z] of [['d', 1.0], ['j', 1.5]] as const) {
      const v = g(id);
      const d = simboloNaCotaDoCorte(montar(sag, tilt).p, v, z);
      const esperado = z * Math.tan((tilt * Math.PI) / 180);
      const normal = (d.center.x - v.center.x) * v.n.x + (d.center.y - v.center.y) * v.n.y;
      expect(Math.abs(normal), `${id} ${sag}/${tilt}`).toBeCloseTo(Math.abs(esperado), 3);
      expect(Math.hypot(d.center.x - v.center.x, d.center.y - v.center.y)).toBeCloseTo(Math.abs(esperado), 3);
    }
  });

  it('a esquadria da parede curva e inclinada tem o mesmo vão na planta que na parede só curva (largura do tipo)', () => {
    const ci = montar(1.5, 15);
    const curva = montar(1.5, 0);
    for (const id of ['d', 'j']) {
      expect(ci.g(id).width).toBeCloseTo(curva.g(id).width, 9);
      expect(ci.g(id).offset).toBeCloseTo(curva.g(id).offset, 9);
      expect(ci.g(id).center.x).toBeCloseTo(curva.g(id).center.x, 9);
    }
  });

  it('os traços da esquadria na planta são curvos: os pontos do batente ficam sobre arcos concêntricos com a parede', () => {
    for (const [sag, tilt] of [[1.5, 0], [1.5, 15]] as const) {
      const { p } = montar(sag, tilt);
      const f = frameOfWall(p, 'w')!;
      const g = openingGeometry(p, p.elements.j as Opening, f);
      const m = buildOpeningModel(p, p.elements.j as Opening, g, f);
      const caminhos = openingPlanWorldPaths(g, m, { detail: 'high', angle: 0, showSwing: false, cutZ: 1.5 } as never).filter((c) => c.closed);
      expect(caminhos.length).toBeGreaterThan(0);
      const arc = f.arc!;
      const raios = caminhos.flatMap((c) => c.pts.map((q) => Math.hypot(q.x - arc.center.x, q.y - arc.center.y)));
      // Reta tangente: os cantos do vão de 1,2 m se afastariam do arco 1,2²/(8·3,75) ≈ 4,8 cm além da meia espessura; curvo: dentro dela.
      for (const r of raios) expect(Math.abs(r - arc.radius)).toBeLessThan(0.1 + 0.02);
    }
  });
});
