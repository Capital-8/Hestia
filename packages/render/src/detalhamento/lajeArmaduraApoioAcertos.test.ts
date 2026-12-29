import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import {
  ProjectStore,
  createEmptyProject,
  makeBeam,
  makeLevel,
  makeSlab,
  type Beam,
  type Project,
} from '@hestia/model';
import { detalharArmacaoDoNivel } from './lajeNivel.ts';

const OPC = { lang: 'pt' as const, perfil: 'cor' as const, escalaPlanta: 50 };
const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  { x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 },
];
const reto = (id: string, ax: number, ay: number, bx: number, by: number): Omit<Beam, 'order'> =>
  makeBeam({ id, typeId: 'bt_conc_20x50', levelId: 'lv_0', a: { x: ax, y: ay }, b: { x: bx, y: by } });

function base(): ProjectStore {
  const p = createEmptyProject('laje negativa - dobra na planta');
  p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
  p.slabTypes.ls_mac12 = {
    ...p.slabTypes.ls_mac12!,
    estrutural: true,
    recobrimentoMm: 20,
    armadura: [],
  };
  return new ProjectStore(p);
}

function hooksDaNegativa(p: Project) {
  const d = detalharArmacaoDoNivel(p, 'lv_0', OPC);
  const neg = d.desenhos.find((x) => x.id === 'nivel-negativa')!;
  expect(neg).toBeDefined();
  return neg.lista.strokes
    .filter((s) => (s.role === 'barra' || s.role === 'barra-negativa') && s.pts.length === 2)
    .map((s) => ({ a: s.pts[0]!, b: s.pts[1]!, len: Math.hypot(s.pts[1]!.x - s.pts[0]!.x, s.pts[1]!.y - s.pts[0]!.y) }))
    .filter((s) => Math.abs(s.len - 0.1) < 1e-6);
}

describe('laje negativa: dobra na ponta em que está no caminho 3D', () => {
  it('nas quatro direções: V1/V3 (embaixo/esquerda) e V2/V4 (cima/direita) com a dobra dentro da viga', () => {
    const s = base();
    const vigas: Array<[string, number, number, number, number]> = [
      ['v1', 0, 0, 4, 0],
      ['v2', 4, 0, 4, 3],
      ['v3', 0, 3, 4, 3],
      ['v4', 0, 0, 0, 3],
    ];
    for (const [id, ax, ay, bx, by] of vigas) s.exec({ type: 'addBeam', beam: reto(id, ax, ay, bx, by) });
    s.exec({
      type: 'addSlab',
      slab: makeSlab({
        id: 'laje',
        typeId: 'ls_mac12',
        levelId: 'lv_0',
        boundary: rect(-0.1, -0.1, 4.1, 3.1),
        apoiosBorda: [
          { borda: 0, tipo: 'face', vigaId: 'v1' },
          { borda: 1, tipo: 'face', vigaId: 'v2' },
          { borda: 2, tipo: 'face', vigaId: 'v3' },
          { borda: 3, tipo: 'face', vigaId: 'v4' },
        ],
        armadurasApoio: [
          { borda: 0, vigaId: 'v1', bitolaMm: 10, espacamentoCm: 20, esquerdaM: 0.75, direitaM: 0, pernaM: 0.1 },
          { borda: 1, vigaId: 'v2', bitolaMm: 10, espacamentoCm: 20, esquerdaM: 0.75, direitaM: 0, pernaM: 0.1 },
          { borda: 2, vigaId: 'v3', bitolaMm: 10, espacamentoCm: 20, esquerdaM: 0.75, direitaM: 0, pernaM: 0.1 },
          { borda: 3, vigaId: 'v4', bitolaMm: 10, espacamentoCm: 20, esquerdaM: 0.75, direitaM: 0, pernaM: 0.1 },
        ],
      }),
    });
    const hooks = hooksDaNegativa(s.project);
    // Horizontais: barras das vigas de baixo (y=0,025) e de cima (y=3,175) no quadro local (origem -0,1).
    const horizontais = hooks.filter((h) => Math.abs(h.a.y - h.b.y) < 1e-6);
    const verticais = hooks.filter((h) => Math.abs(h.a.x - h.b.x) < 1e-6);
    expect(horizontais.length).toBeGreaterThan(0);
    expect(verticais.length).toBeGreaterThan(0);
    expect(horizontais.some((h) => Math.abs(h.a.y - 0.025) < 1e-6)).toBe(true);
    expect(horizontais.some((h) => Math.abs(h.a.y - 3.175) < 1e-6)).toBe(true);
    expect(horizontais.some((h) => Math.abs(h.a.y - 0.775) < 1e-6)).toBe(false);
    expect(verticais.some((h) => Math.abs(h.a.x - 0.025) < 1e-6)).toBe(true);
    expect(verticais.some((h) => Math.abs(h.a.x - 4.175) < 1e-6)).toBe(true);
    expect(verticais.some((h) => Math.abs(h.a.x - 0.775) < 1e-6)).toBe(false);
  });

  it('balanço: a dobra da principal fica na ponta livre (borda menos cobrimento e meia barra), não no painel vizinho', () => {
    const s = base();
    s.exec({ type: 'addBeam', beam: reto('v_sup', 5, 0, 5, 4) });
    s.exec({
      type: 'addSlab',
      slab: makeSlab({
        id: 'vizinho',
        typeId: 'ls_mac12',
        levelId: 'lv_0',
        boundary: rect(4, 0, 5, 4),
        apoiosBorda: [{ borda: 1, tipo: 'eixo', vigaId: 'v_sup' }],
        armadurasApoio: [],
      }),
    });
    s.exec({
      type: 'addSlab',
      slab: makeSlab({
        id: 'bal',
        typeId: 'ls_mac12',
        levelId: 'lv_0',
        boundary: rect(5, 0, 6, 4),
        balanco: true,
        apoiosBorda: [
          { borda: 0, tipo: 'livre' },
          { borda: 1, tipo: 'livre' },
          { borda: 2, tipo: 'livre' },
          { borda: 3, tipo: 'eixo', vigaId: 'v_sup' },
        ],
        armaduraBalanco: {
          bitolaMm: 10,
          espacamentoCm: 20,
          dentroPainelM: 0.5,
          dobraPontaM: 0.05,
          distBitolaMm: 6.3,
          distEspacamentoCm: 20,
          pernaM: 0.12,
        },
      }),
    });
    const hooks = hooksDaNegativa(s.project);
    // Painel desenhado com origem x=5: ponta livre em x=5,975 -> 0,975 no desenho; painel vizinho em x=4,5 -> -0,5.
    expect(hooks).toHaveLength(1);
    expect(hooks[0]!.a.x).toBeCloseTo(0.975, 6);
    expect(Math.abs(hooks[0]!.a.y - hooks[0]!.b.y)).toBeGreaterThan(0.09);
    expect(Math.abs(hooks[0]!.a.x + 0.5)).toBeGreaterThan(1e-6);
  });
});
