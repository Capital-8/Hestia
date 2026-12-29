import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { beamsOnLevel, createEmptyProject, isSlab, makeBeam, makeLevel, makeSlab, migrateProject, type Element, type Project, type Slab } from '@hestia/model';
import { LIGHT } from './types.ts';
import { defaultPaint } from './style.ts';
import { bordasLivresDaForma, trechosLivres } from './formasBordas.ts';

const ret = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];

/** Laje 6 x 4 sobre quatro vigas (eixo y = 0, 3, x = 0, 6): de y = 3 a 4 é balanço. */
function cenario(ate: number): Project {
  const p = createEmptyProject('formas');
  p.levels = [makeLevel({ id: 'lv_0', name: 'T', elevation: 0 })];
  p.slabTypes.ls_mac12 = { ...p.slabTypes.ls_mac12!, estrutural: true };
  const add = (e: object, order: number): void => {
    const el = e as Element;
    p.elements[el.id] = { ...el, order } as Element;
  };
  [[0, 0, 6, 0], [0, 3, 6, 3], [0, 0, 0, 3], [6, 0, 6, 3]].forEach(([ax, ay, bx, by], i) =>
    add(makeBeam({ id: `v${i}`, typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: ax!, y: ay! }, b: { x: bx!, y: by! } }), i + 1));
  add(makeSlab({ id: 'laje', typeId: 'ls_mac12', levelId: 'lv_0', boundary: ret(0, 0, 6, ate) }), 9);
  p.planViews = [{ id: 'pv', levelId: 'lv_0', name: 'F', discipline: 'estrutura', hidden: { categories: ['slab'] }, annotations: { tags: [{ id: 't', hostId: 'laje', at: { x: 1, y: 1 }, property: 'mark' }] } }] as never;
  return p;
}

const naAresta = (q: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): boolean =>
  Math.abs(Math.hypot(q.x - a.x, q.y - a.y) + Math.hypot(q.x - b.x, q.y - b.y) - Math.hypot(b.x - a.x, b.y - a.y)) < 1e-4;

const ops = (p: Project, planId = 'pv', levelId = 'lv_0') => bordasLivresDaForma(p, levelId, planId, LIGHT, defaultPaint('beam', 50));

describe('borda livre e vãos na planta de formas', () => {
  it('pano todo sobre vigas não acrescenta nada', () => {
    expect(ops(cenario(3))).toEqual([]);
  });

  it('o balanço sai com as três bordas livres, até a face da viga', () => {
    const tracos = ops(cenario(4)).map((s) => s.pts);
    expect(tracos).toHaveLength(3);
    const comprimento = tracos.reduce((t, [a, b]) => t + Math.hypot(b!.x - a!.x, b!.y - a!.y), 0);
    // 6 m na ponta e, de cada lado, o que passa da ponta da viga (y = 3 mais meia largura, com a folga) até y = 4.
    expect(comprimento).toBeCloseTo(6 + 2 * (1 - 0.075), 1);
  });

  it('divisa entre panos da mesma laje não é borda; com outra cota, é', () => {
    const p = cenario(4);
    const laje = p.elements.laje as Slab;
    p.elements.laje = { ...laje, boundary: ret(0, 0, 6, 3.5) } as Element;
    p.elements.resto = { ...laje, id: 'resto', order: 10, boundary: ret(0, 3.5, 6, 4) } as Element;
    const naDivisa = () => ops(p).filter((s) => s.pts.every((q) => Math.abs(q.y - 3.5) < 1e-9));
    expect(naDivisa()).toEqual([]);
    p.elements.resto = { ...p.elements.resto!, heightOffset: -0.1 } as Element;
    expect(naDivisa()).toHaveLength(1);
  });

  it('a borda livre encosta na ponta solta da viga', () => {
    const p = cenario(4);
    const viga = makeBeam({ id: 'solta', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 3, y: 4 }, b: { x: 6, y: 4 } });
    p.elements.solta = { ...viga, order: 11 } as Element;
    const ponta = ops(p).filter((s) => s.pts.every((q) => Math.abs(q.y - 4) < 1e-9)).flatMap((s) => s.pts.map((q) => q.x));
    expect(Math.max(...ponta)).toBeCloseTo(3, 1);
    expect(Math.max(...ponta)).toBeGreaterThan(2.97);
  });

  it('vão de quatro lados sai com o contorno e o X; vista com laje visível não duplica', () => {
    const p = cenario(3);
    p.elements.laje = { ...p.elements.laje!, holes: [ret(2, 1, 3, 2)] } as Element;
    expect(ops(p)).toHaveLength(6);
    p.planViews![0]!.hidden = { categories: [] } as never;
    expect(ops(p)).toEqual([]);
  });

  it('na vitrine todo pano marcado tem o contorno fechado por viga ou borda livre', () => {
    const bruto = JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8')) as { project?: unknown };
    const p = migrateProject(bruto.project ?? bruto);
    let panos = 0;
    for (const planId of ['pv_est_sup', 'pv_est_cob']) {
      const vista = p.planViews!.find((v) => v.id === planId)!;
      const tracos = ops(p, planId, vista.levelId).map((s) => s.pts);
      // Cada borda: o que as vigas não cobrem está coberto pelos traços desenhados.
      const vigas = beamsOnLevel(p, vista.levelId).map((b) => {
        const d = { x: b.b.x - b.a.x, y: b.b.y - b.a.y };
        return { a: b.a, d, l: Math.hypot(d.x, d.y) };
      });
      const apoiado = (q: { x: number; y: number }): boolean => vigas.some((v) => {
        const t = ((q.x - v.a.x) * v.d.x + (q.y - v.a.y) * v.d.y) / v.l;
        return t > -0.4 && t < v.l + 0.4 && Math.abs((q.x - v.a.x) * v.d.y - (q.y - v.a.y) * v.d.x) / v.l < 0.35;
      });
      const desenhado = (q: { x: number; y: number }): boolean => tracos.some(([a, b]) => naAresta(q, a!, b!));
      for (const tag of vista.annotations!.tags!) {
        const s = p.elements[tag.hostId];
        if (!isSlab(s)) continue;
        panos += 1;
        // A etiqueta fica dentro do próprio pano (LJ20 é o anel do beiral).
        const dentro = (anel: readonly { x: number; y: number }[]): boolean => anel.reduce((n, a, i) => {
          const b = anel[(i + 1) % anel.length]!;
          return (a.y > tag.at.y) !== (b.y > tag.at.y) && tag.at.x < ((b.x - a.x) * (tag.at.y - a.y)) / (b.y - a.y) + a.x ? !n : n;
        }, false);
        expect(dentro(s.boundary) && !(s.holes ?? []).some(dentro), `${planId} etiqueta ${s.marca}`).toBe(true);
        (s as Slab).boundary.forEach((a, i) => {
          const b = s.boundary[(i + 1) % s.boundary.length]!;
          for (let k = 1; k < 100; k++) {
            const q = { x: a.x + ((b.x - a.x) * k) / 100, y: a.y + ((b.y - a.y) * k) / 100 };
            const continua = Object.values(p.elements).some((o) => isSlab(o) && o.id !== s.id && o.levelId === s.levelId && o.typeId === s.typeId
              && o.boundary.some((c, j) => naAresta(q, c, o.boundary[(j + 1) % o.boundary.length]!)));
            expect(apoiado(q) || desenhado(q) || continua, `${planId} ${s.marca} ${q.x.toFixed(2)},${q.y.toFixed(2)}`).toBe(true);
          }
        });
      }
    }
    expect(panos).toBeGreaterThan(20);
  }, 60_000);

  it('segmento dentro da viga não tem trecho livre', () => {
    expect(trechosLivres({ x: 0, y: 0.075 }, { x: 2, y: 0.075 }, [ret(-1, -0.075, 3, 0.075)])).toEqual([]);
  });
});
