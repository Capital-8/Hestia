/**
 * Cada corte mostra o concreto inteiro que a sua armadura atravessa: nenhuma barra (linha ou ponto) fica fora do
 * concreto desenhado, com e sem viga, em escada reta, em L e em U.
 */
import { describe, expect, it } from 'vitest';
import { pointInRing, type Vec2 } from '@hestia/geom';
import {
  createEmptyProject,
  defaultStairTypeId,
  makeBeam,
  makeFloor,
  makeLevel,
  makeSlab,
  makeStair,
  type Element,
  type Project,
  type StairCurve,
  type StairLanding,
  type StairRun,
} from '@hestia/model';
import { detalharEscada } from './escada.ts';
import { PALETAS } from './estilo.ts';

const h = 3 / 17;
const ln = (ax: number, ay: number, bx: number, by: number): StairCurve => ({ a: { x: ax, y: ay }, b: { x: bx, y: by }, sag: 0 });

function lance(id: string, x: number, y: number, ux: number, uy: number, n: number, passo: number): StairRun {
  const L = (n - 1) * passo;
  const at = (s: number, f: number) => ({ x: x + ux * s - uy * f, y: y + uy * s + ux * f });
  const l = (a: Vec2, b: Vec2) => ln(a.x, a.y, b.x, b.y);
  return {
    id,
    kind: 'run',
    boundaryLeft: [l(at(0, 0), at(L, 0))],
    boundaryRight: [l(at(0, 1.2), at(L, 1.2))],
    risers: Array.from({ length: n }, (_, i) => l(at(i * passo, 0), at(i * passo, 1.2))),
    path: [],
  };
}

const patamar = (x0: number, x1: number, y1: number): StairLanding => ({
  id: 'p1',
  kind: 'landing',
  boundary: [ln(x0, 0, x1, 0), ln(x1, 0, x1, y1), ln(x1, y1, x0, y1), ln(x0, y1, x0, 0)],
});

type Forma = 'reta' | 'L' | 'U';

function projeto(forma: Forma, comViga: boolean, passo: number, esp: number): Project {
  const l1 = 8 * passo;
  const x2 = l1 + 1.2;
  const p = createEmptyProject('Concreto desenhado');
  p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }), makeLevel({ id: 'lv_1', name: 'Superior', elevation: 3 })];
  p.stairTypes[defaultStairTypeId] = { ...p.stairTypes[defaultStairTypeId]!, structuralDepth: esp, landingThickness: esp };
  const camadas = [
    { function: 'finish1' as const, materialId: 'mat_ceramica', thickness: 0.04, wraps: false },
    { function: 'structure' as const, materialId: 'mat_concreto', thickness: 0.12, wraps: false },
  ];
  p.slabTypes.ls_t = { ...Object.values(p.slabTypes)[0]!, id: 'ls_t', layers: camadas };
  p.floorTypes.ft_t = { ...Object.values(p.floorTypes)[0]!, id: 'ft_t', layers: camadas };
  p.beamTypes = { ...p.beamTypes!, bt_v: { ...p.beamTypes!['bt_conc_15x40']!, id: 'bt_v', width: 0.15, depth: 0.4 } };
  const segundo =
    forma === 'reta' ? lance('r2', x2, 0, 1, 0, 8, passo) : forma === 'L' ? lance('r2', x2, 1.2, 0, 1, 8, passo) : lance('r2', l1, 2.5, -1, 0, 8, passo);
  const els: Record<string, Element> = {};
  let ordem = 1;
  const por = <T extends { id: string }>(e: T): void => {
    els[e.id] = { ...e, order: ordem++ } as unknown as Element;
  };
  const comps = [lance('r1', 0, 0, 1, 0, 9, passo), patamar(l1, x2, forma === 'U' ? 2.5 : 1.2), segundo];
  por(makeStair({ id: 'st', typeId: defaultStairTypeId, levelId: 'lv_0', topLevelId: 'lv_1', components: comps, mark: 'E1' }));
  const ret = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  const fim = x2 + 7 * passo;
  const chegada =
    forma === 'reta' ? ret(fim, -0.4, fim + 2, 1.6) : forma === 'L' ? ret(x2 - 1.4, 1.2 + 7 * passo, x2 + 0.2, 3.2 + 7 * passo) : ret(l1 - 7 * passo - 2, 1.3, l1 - 7 * passo, 2.5);
  por(makeFloor({ id: 'piso', typeId: 'ft_t', levelId: 'lv_0', boundary: ret(-1.5, -1, 0.6, 1.6) }));
  por(makeSlab({ id: 'laje', typeId: 'ls_t', levelId: 'lv_1', boundary: chegada }));
  if (comViga) {
    const vigas: [string, number, number][] = [['V1', 0, -0.04], ['V2', l1, 9 * h]];
    if (forma === 'reta') vigas.push(['V3', x2, 9 * h], ['V4', fim, 2.96]);
    else vigas.push(['V3', x2, 9 * h]);
    for (const [id, x, topo] of vigas) {
      por({ ...makeBeam({ id, typeId: 'bt_v', levelId: 'lv_0', a: { x, y: -0.4 }, b: { x, y: forma === 'U' ? 2.9 : 1.6 } }), zOffset: topo });
    }
  }
  p.elements = els;
  return p;
}

const CASOS = (['reta', 'L', 'U'] as const).flatMap((forma) =>
  [true, false].flatMap((comViga) =>
    [
      { passo: 0.28, esp: 0.15 },
      { passo: 0.32, esp: 0.2 },
      { passo: 0.25, esp: 0.12 },
    ].map((m) => ({ forma, comViga, ...m })),
  ),
);

describe('armadura dentro do concreto desenhado em cada corte', () => {
  it.each(CASOS)('escada $forma, viga $comViga, piso $passo, laje $esp', ({ forma, comViga, passo, esp }) => {
    const cortes = detalharEscada(projeto(forma, comViga, passo, esp), 'st', { lang: 'pt', perfil: 'cor' }).desenhos.filter((d) => d.tipo === 'corte');
    expect(cortes).toHaveLength(2);
    const pal = PALETAS.cor;
    for (const corte of cortes) {
      const concreto = corte.lista.fills.filter((f) => f.color === pal.concreto).flatMap((f) => f.polygons.map((r) => r[0]!));
      // Na linha de interrupção a barra é cortada junto com o concreto: ali a sonda não passa da borda.
      const xs = concreto.flat().map((v) => v.x);
      const [minX, maxX] = [Math.min(...xs) + 1e-4, Math.max(...xs) - 1e-4];
      const dentro = (q: Vec2): boolean =>
        [[0.006, 0], [-0.006, 0], [0, 0.006], [0, -0.006]].every(([dx, dy]) =>
          concreto.some((a) => pointInRing({ x: Math.min(maxX, Math.max(minX, q.x + dx!)), y: q.y + dy! }, a)),
        );
      const barras = corte.lista.strokes.filter((s) => s.role === 'barra' || s.role === 'barra-negativa');
      expect(barras.length).toBeGreaterThan(0);
      const fora: string[] = [];
      for (const b of barras) {
        for (let i = 1; i < b.pts.length; i++) {
          const a = b.pts[i - 1]!;
          const z = b.pts[i]!;
          for (let k = 0; k <= 40; k++) {
            const q = { x: a.x + ((z.x - a.x) * k) / 40, y: a.y + ((z.y - a.y) * k) / 40 };
            if (!dentro(q)) fora.push(`${corte.id} (${q.x.toFixed(3)}, ${q.y.toFixed(3)})`);
          }
        }
      }
      for (const f of corte.lista.fills.filter((x) => x.color === pal.barra || x.color === pal.estriboCorte)) {
        const r = f.polygons[0]![0]!;
        if (r.length < 8) continue;
        const q = { x: r.reduce((n, v) => n + v.x, 0) / r.length, y: r.reduce((n, v) => n + v.y, 0) / r.length };
        if (!dentro(q)) fora.push(`${corte.id} ponto (${q.x.toFixed(3)}, ${q.y.toFixed(3)})`);
      }
      expect(fora.slice(0, 6)).toEqual([]);
    }
  });
});
