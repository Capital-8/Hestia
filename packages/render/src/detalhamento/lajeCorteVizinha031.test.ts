import { describe, expect, it } from 'vitest';
import { makeBeam, makeSlab, createEmptyProject, ProjectStore } from '@hestia/model';
import { detalharLaje } from './laje.ts';

const rect = (x0: number, x1: number) => [{ x: x0, y: 0 }, { x: x1, y: 0 }, { x: x1, y: 3 }, { x: x0, y: 3 }];

describe('corte de laje com vizinha de mesmo nível', () => {
  it('a vizinha e a própria laje são desenhadas pelo topo estrutural: sem degrau com acabamento por cima', () => {
    const p = createEmptyProject('vizinha');
    const tipo = p.slabTypes.ls_mac12!;
    p.slabTypes.ls_mac12 = {
      ...tipo,
      estrutural: true,
      layers: [{ ...tipo.layers[0]!, function: 'finish1', thickness: 0.05 }, ...tipo.layers],
      armadura: [{ papel: 'malha', face: 'inferior', direcao: 'x', bitolaMm: 8, espacamentoCm: 20 }],
    };
    const s = new ProjectStore(p);
    const vigas = [[0, 0, 8, 0], [0, 3, 8, 3], [0, 0, 0, 3], [4, 0, 4, 3], [8, 0, 8, 3]] as const;
    vigas.forEach(([ax, ay, bx, by], i) => s.exec({ type: 'addBeam', beam: makeBeam({ id: `v${i}`, typeId: 'bt_conc_20x50', levelId: 'lv_0', a: { x: ax, y: ay }, b: { x: bx, y: by } }) }));
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 'L1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 4), marca: 'L1' }) });
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 'L2', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(4, 8), marca: 'L2' }) });

    const corte = detalharLaje(s.project, 'L1', { lang: 'pt', perfil: 'cor' }).desenhos.find((d) => d.id === 'corte-A')!;
    const concretos = corte.lista.fills
      .filter((f) => f.color === '#a8a8a8' && f.polygons[0]?.[0]?.length === 4)
      .map((f) => f.polygons[0]![0]!);
    const vizinhas = concretos.filter((c) => Math.min(...c.map((q) => q.x)) >= 3.9 && Math.max(...c.map((q) => q.x)) > 4.12);
    const proprias = concretos.filter((c) => Math.max(...c.map((q) => q.x)) - Math.min(...c.map((q) => q.x)) > 2);
    expect(vizinhas.length).toBeGreaterThan(0);
    expect(proprias.length).toBeGreaterThan(0);
    const topo = (cs: typeof concretos): number => Math.max(...cs.flatMap((c) => c.map((q) => q.y)));
    expect(topo(vizinhas)).toBeCloseTo(topo(proprias), 6);
  });
});
