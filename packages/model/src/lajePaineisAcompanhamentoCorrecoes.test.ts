import { describe, expect, it } from 'vitest';
import { boxOf, intersection, multiArea, union, type MultiPolygon, type Vec2 } from '@hestia/geom';
import {
  ProjectStore,
  createEmptyProject,
  estatisticasPaineisLaje,
  findBeamType,
  isBeam,
  isSlab,
  makeBeam,
  makeSlab,
  makeWall,
  zerarEstatisticasPaineisLaje,
  type Beam,
  type Element,
  type Id,
  type Slab,
} from './index.ts';

const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

const reto = (id: string, ax: number, ay: number, bx: number, by: number): Omit<Beam, 'order'> =>
  makeBeam({ id, typeId: 'bt_conc_20x50', levelId: 'lv_0', a: { x: ax, y: ay }, b: { x: bx, y: by } });

function casaLaje(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Laje 8x4 — correções'));
  for (const v of [
    reto('E', 0, 0, 0, 4),
    reto('D', 8, 0, 8, 4),
    reto('B', 0, 0, 8, 0),
    reto('C', 0, 4, 8, 4),
    reto('M', 4, 0, 4, 4),
  ]) s.exec({ type: 'addBeam', beam: v });
  s.exec({
    type: 'addSlab',
    slab: makeSlab({ id: 'laje', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(-0.1, -0.1, 8.1, 4.1), marca: 'LJ1' }),
  });
  s.exec({ type: 'splitSlabByBeams', id: 'laje' });
  return s;
}

const paineis = (s: ProjectStore): Slab[] =>
  Object.values(s.project.elements)
    .filter(isSlab)
    .sort((a, b) => a.id.localeCompare(b.id));

const shape = (s: Slab): MultiPolygon => [[s.boundary, ...s.holes]];

const meioDaBorda = (s: Slab, i: number): Vec2 => {
  const a = s.boundary[i]!;
  const b = s.boundary[(i + 1) % s.boundary.length]!;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
};

function distPontoSegmento(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 < 1e-18 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

function conferirProjeto(s: ProjectStore, esperado?: { area?: number; n?: number }): void {
  const ps = paineis(s);
  expect(ps.length).toBeGreaterThan(0);
  if (esperado?.n !== undefined) expect(ps.length).toBe(esperado.n);
  const soma = ps.reduce((acc, p) => acc + multiArea(shape(p)), 0);
  const uniao = multiArea(union(...ps.map(shape)));
  expect(soma).toBeCloseTo(uniao, 6);
  for (let i = 0; i < ps.length; i++) {
    for (let j = i + 1; j < ps.length; j++) {
      expect(multiArea(intersection(shape(ps[i]!), shape(ps[j]!)))).toBeCloseTo(0, 6);
    }
  }
  if (esperado?.area !== undefined) expect(soma).toBeCloseTo(esperado.area, 4);
  const marks = ps.map((p) => p.mark.trim());
  const marcas = ps.map((p) => (p.marca ?? '').trim()).filter((m) => m !== '');
  expect(new Set(marks).size).toBe(marks.length);
  expect(new Set(marcas).size).toBe(marcas.length);
  // Toda aresta que cai sob o corpo/eixo de uma viga precisa estar apoiada (não livre).
  const vigas = Object.values(s.project.elements).filter(isBeam);
  for (const p of ps) {
    const apoios = p.apoiosBorda ?? [];
    for (let i = 0; i < p.boundary.length; i++) {
      const ap = apoios.find((a) => a.borda === i);
      if (!ap || ap.tipo !== 'livre') continue;
      const mid = meioDaBorda(p, i);
      for (const v of vigas) {
        if (v.levelId !== p.levelId) continue;
        const tipo = findBeamType(s.project, v.typeId);
        const half = (tipo?.width ?? 0.2) / 2;
        const a = v.a;
        const b = v.b;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const l2 = dx * dx + dy * dy;
        if (l2 < 1e-18) continue;
        const t = ((mid.x - a.x) * dx + (mid.y - a.y) * dy) / l2;
        if (t < 0.02 || t > 0.98) continue;
        if (distPontoSegmento(mid, a, b) <= half + 0.01) {
          throw new Error(`${p.id} borda ${i} sob a viga ${v.id} ficou livre`);
        }
      }
    }
  }
}

describe('laje acompanhada: correções de borda, marca, lote e ferramentas', () => {
  it('1: mover a viga de borda D acompanha as faces e atualiza grupoContorno; apagar D deixa a borda livre no lugar', () => {
    const fora = casaLaje();
    fora.exec({ type: 'updateElements', ids: ['D'], patch: { a: { x: 9, y: 0 }, b: { x: 9, y: 4 } } });
    const p9 = paineis(fora);
    expect(p9.map((p) => p.id)).toEqual(['laje', 'laje_2']);
    const b9 = boxOf(p9[1]!.boundary);
    const b90 = boxOf(p9[0]!.boundary);
    expect(b90.minX).toBeCloseTo(-0.1, 6);
    expect(b90.maxX).toBeCloseTo(4, 6);
    expect(b90.minY).toBeCloseTo(-0.1, 6);
    expect(b90.maxY).toBeCloseTo(4.1, 6);
    expect(b9.minX).toBeCloseTo(4, 6);
    expect(b9.maxX).toBeCloseTo(9.1, 6);
    expect(b9.minY).toBeCloseTo(-0.1, 6);
    expect(b9.maxY).toBeCloseTo(4.1, 6);
    expect(boxOf(p9[1]!.grupoContorno!).maxX).toBeCloseTo(9.1, 6);
    expect(p9[1]!.apoiosBorda!.some((a) => a.tipo === 'face' && a.vigaId === 'D')).toBe(true);
    conferirProjeto(fora, { area: 38.64, n: 2 });
    const depois9 = JSON.stringify(fora.project);
    fora.undo();
    expect(paineis(fora).map((p) => p.id)).toEqual(['laje', 'laje_2']);
    expect(boxOf(paineis(fora)[1]!.boundary).maxX).toBeCloseTo(8.1, 6);
    fora.redo();
    expect(JSON.stringify(fora.project)).toBe(depois9);

    const dentro = casaLaje();
    dentro.exec({ type: 'transform', ids: ['D'], transform: { kind: 'translate', d: { x: -1, y: 0 } } });
    const p7 = paineis(dentro);
    expect(p7.map((p) => p.id)).toEqual(['laje', 'laje_2']);
    const b7 = boxOf(p7[1]!.boundary);
    const b70 = boxOf(p7[0]!.boundary);
    expect(b70.minX).toBeCloseTo(-0.1, 6);
    expect(b70.maxX).toBeCloseTo(4, 6);
    expect(b70.minY).toBeCloseTo(-0.1, 6);
    expect(b70.maxY).toBeCloseTo(4.1, 6);
    expect(b7.minX).toBeCloseTo(4, 6);
    expect(b7.maxX).toBeCloseTo(7.1, 6);
    expect(b7.minY).toBeCloseTo(-0.1, 6);
    expect(b7.maxY).toBeCloseTo(4.1, 6);
    expect(boxOf(p7[1]!.grupoContorno!).maxX).toBeCloseTo(7.1, 6);
    conferirProjeto(dentro, { area: 30.24, n: 2 });
    const depois7 = JSON.stringify(dentro.project);
    dentro.undo();
    expect(JSON.stringify(dentro.project)).toBe(JSON.stringify(casaLaje().project));
    dentro.redo();
    expect(JSON.stringify(dentro.project)).toBe(depois7);

    const apagada = casaLaje();
    apagada.exec({ type: 'deleteElements', ids: ['D'] });
    const ps = paineis(apagada);
    expect(ps).toHaveLength(2);
    expect(boxOf(ps[1]!.boundary).maxX).toBeCloseTo(8.1, 6);
    const direita = ps[1]!.apoiosBorda!.find((a) => Math.abs(meioDaBorda(ps[1]!, a.borda).x - 8.1) < 1e-6);
    expect(direita?.tipo).toBe('livre');
    conferirProjeto(apagada, { area: 34.44, n: 2 });
    apagada.undo();
    expect(paineis(apagada).length).toBe(2);
    expect((apagada.project.elements.laje_2 as Slab).apoiosBorda!.some((a) => a.tipo === 'face' && a.vigaId === 'D')).toBe(true);
  });

  it('1: viga inclinada em planta e canto entre duas vigas atualizam o grupoContorno; sem solução mantém os painéis e avisa', () => {
    const base = new ProjectStore(createEmptyProject('Laje inclinada'));
    for (const v of [
      reto('E', 0, 0, 0, 4),
      reto('B', 0, 0, 8, 0),
      reto('C', 0, 4, 6, 4),
      reto('D', 8, 0, 6, 4),
      reto('M', 4, 0, 4, 4),
    ]) base.exec({ type: 'addBeam', beam: v });
    base.exec({
      type: 'addSlab',
      slab: makeSlab({
        id: 'laje',
        typeId: 'ls_mac12',
        levelId: 'lv_0',
        boundary: [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 6, y: 4 }, { x: 0, y: 4 }],
        marca: 'LJ1',
      }),
    });
    base.exec({ type: 'splitSlabByBeams', id: 'laje' });
    conferirProjeto(base, { n: 2 });
    base.exec({ type: 'updateElements', ids: ['D'], patch: { a: { x: 9, y: 0 }, b: { x: 7, y: 4 } } });
    conferirProjeto(base, { n: 2 });
    const direita = paineis(base).find((p) => p.apoiosBorda?.some((a) => a.tipo === 'face' && a.vigaId === 'D'))!;
    expect(direita).toBeDefined();
    expect(Math.max(...direita.grupoContorno!.map((q) => q.x))).toBeCloseTo(9.1617, 3);
    expect(Math.max(...direita.grupoContorno!.map((q) => q.y))).toBeCloseTo(4.1, 3);
    expect(direita.apoiosBorda!.some((a) => a.tipo === 'face' && a.vigaId === 'D')).toBe(true);

    const invalido = casaLaje();
    const antes = JSON.stringify(invalido.project);
    invalido.exec({ type: 'updateElements', ids: ['D'], patch: { a: { x: -8, y: 0 }, b: { x: -8, y: 4 } } });
    expect(paineis(invalido).map((p) => p.id)).toEqual(['laje', 'laje_2']);
    expect(boxOf(paineis(invalido)[1]!.boundary).maxX).toBeCloseTo(8.1, 6);
    expect(paineis(invalido).every((p) => p.avisoAcompanhamento === true)).toBe(true);
    invalido.undo();
    expect(JSON.stringify(invalido.project)).toBe(antes);
  });

  it('2: painel novo recebe marca e mark novos e únicos; os demais dados continuam herdados', () => {
    const s = casaLaje();
    s.exec({
      type: 'addBeam',
      beam: makeBeam({
        id: 'N',
        typeId: 'bt_conc_20x50',
        levelId: 'lv_0',
        a: { x: 6, y: 0 },
        b: { x: 6, y: 4 },
      }),
    });
    const todos = paineis(s);
    expect(todos).toHaveLength(3);
    expect(new Set(todos.map((p) => p.mark)).size).toBe(3);
    expect(new Set(todos.map((p) => p.marca)).size).toBe(3);
    expect(todos.map((p) => p.marca).sort()).toEqual(['LJ1', 'LJ2', 'LJ3']);
    expect(todos.map((p) => p.mark).sort()).toEqual(['L1', 'L2', 'L3']);
    const novo = todos.find((p) => p.id !== 'laje' && p.id !== 'laje_2')!;
    expect(boxOf(novo.boundary).minX).toBeCloseTo(4, 6);
    expect(boxOf(novo.boundary).maxX).toBeCloseTo(6, 6);
    expect(novo.typeId).toBe('ls_mac12');
    expect(novo.armadura).toEqual((s.project.elements.laje_2 as Slab).armadura);
    conferirProjeto(s, { area: 34.44, n: 3 });
    const depois = JSON.stringify(s.project);
    s.undo();
    expect(paineis(s)).toHaveLength(2);
    s.redo();
    expect(JSON.stringify(s.project)).toBe(depois);
  });

  it('3: lote anota as vigas e refaz uma vez no fim, inclusive aninhado; erro no meio limpa o estado', () => {
    const s = casaLaje();
    zerarEstatisticasPaineisLaje();
    s.exec({
      type: 'batch',
      commands: [
        { type: 'updateElements', ids: ['M'], patch: { a: { x: 4.5, y: 0 }, b: { x: 4.5, y: 4 } } },
        { type: 'updateElements', ids: ['M'], patch: { a: { x: 5, y: 0 }, b: { x: 5, y: 4 } } },
      ],
    });
    expect(estatisticasPaineisLaje().calculos).toBe(1);
    expect(boxOf(paineis(s)[0]!.boundary).maxX).toBeCloseTo(5, 6);
    expect(paineis(s)[1]!.apoiosBorda!.some((a) => a.tipo === 'eixo' && a.vigaId === 'M')).toBe(true);
    conferirProjeto(s, { n: 2 });
    const depois = JSON.stringify(s.project);
    s.undo();
    expect(estatisticasPaineisLaje().calculos).toBe(1);
    expect(boxOf(paineis(s)[0]!.boundary).maxX).toBeCloseTo(4, 6);
    s.redo();
    expect(JSON.stringify(s.project)).toBe(depois);

    const aninhado = casaLaje();
    zerarEstatisticasPaineisLaje();
    aninhado.exec({
      type: 'batch',
      commands: [{
        type: 'batch',
        commands: [{ type: 'updateElements', ids: ['M'], patch: { a: { x: 5, y: 0 }, b: { x: 5, y: 4 } } }],
      }],
    });
    expect(estatisticasPaineisLaje().calculos).toBe(1);
    expect(boxOf(paineis(aninhado)[0]!.boundary).maxX).toBeCloseTo(5, 6);
    expect(boxOf(paineis(aninhado)[1]!.boundary).minX).toBeCloseTo(5, 6);

    const erro = casaLaje();
    const antesErro = JSON.stringify(erro.project);
    zerarEstatisticasPaineisLaje();
    expect(() => erro.exec({
      type: 'batch',
      commands: [
        { type: 'updateElements', ids: ['D'], patch: { a: { x: 9, y: 0 }, b: { x: 9, y: 4 } } },
        { type: 'addBeam', beam: makeBeam({ id: 'x', typeId: 'nao_existe', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 1, y: 0 } }) },
      ],
    })).toThrow();
    expect(JSON.stringify(erro.project)).toBe(antesErro);
    expect(estatisticasPaineisLaje().calculos).toBe(0);
    zerarEstatisticasPaineisLaje();
    erro.exec({ type: 'updateElements', ids: ['M'], patch: { a: { x: 5, y: 0 }, b: { x: 5, y: 4 } } });
    expect(estatisticasPaineisLaje().calculos).toBe(1);
    expect(boxOf(paineis(erro)[0]!.boundary).maxX).toBeCloseTo(5, 6);
    expect(boxOf(paineis(erro)[1]!.boundary).maxX).toBeCloseTo(8.1, 6);
  });

  it('3: lote que já dividiu ou trocou painéis de um grupo não refaz esse grupo no fim', () => {
    const s = new ProjectStore(createEmptyProject('Lote divide'));
    for (const v of [
      reto('E', 0, 0, 0, 4),
      reto('D', 8, 0, 8, 4),
      reto('B', 0, 0, 8, 0),
      reto('C', 0, 4, 8, 4),
      reto('M', 4, 0, 4, 4),
    ]) s.exec({ type: 'addBeam', beam: v });
    s.exec({
      type: 'addSlab',
      slab: makeSlab({ id: 'laje', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 8, 4), marca: 'LJ1' }),
    });
    zerarEstatisticasPaineisLaje();
    s.exec({
      type: 'batch',
      commands: [
        { type: 'splitSlabByBeams', id: 'laje' },
        { type: 'updateElements', ids: ['M'], patch: { a: { x: 5, y: 0 }, b: { x: 5, y: 4 } } },
      ],
    });
    expect(estatisticasPaineisLaje().calculos).toBe(1);
    expect(paineis(s)).toHaveLength(2);
    expect(boxOf(paineis(s)[0]!.boundary).maxX).toBeCloseTo(4, 6);
    expect(boxOf(paineis(s)[1]!.boundary).minX).toBeCloseTo(4, 6);
  });

  it('4: aparar/estender, girar, espelhar sem cópia, alinhar, largura e mover a edificação mantêm as invariantes', () => {
    const casos: Array<{ nome: string; fn: (s: ProjectStore) => void }> = [
      { nome: 'aparar borda', fn: (s) => s.exec({ type: 'updateElements', ids: ['D'], patch: { a: { x: 8, y: 1 }, b: { x: 8, y: 3 } } }) },
      { nome: 'estender borda', fn: (s) => s.exec({ type: 'updateElements', ids: ['D'], patch: { a: { x: 8, y: -1 }, b: { x: 8, y: 5 } } }) },
      { nome: 'estender interna', fn: (s) => s.exec({ type: 'updateElements', ids: ['M'], patch: { a: { x: 4, y: -0.5 }, b: { x: 4, y: 4.5 } } }) },
      { nome: 'aparar interna', fn: (s) => s.exec({ type: 'updateElements', ids: ['M'], patch: { a: { x: 4, y: 0 }, b: { x: 4, y: 3 } } }) },
      {
        nome: 'girar tudo',
        fn: (s) => s.exec({ type: 'transform', ids: Object.keys(s.project.elements), transform: { kind: 'rotate', about: { x: 0, y: 0 }, angle: Math.PI / 2 } }),
      },
      {
        nome: 'espelhar tudo',
        fn: (s) => s.exec({ type: 'transform', ids: Object.keys(s.project.elements), transform: { kind: 'mirror', a: { x: 0, y: 0 }, b: { x: 0, y: 1 } } }),
      },
      {
        nome: 'alinhar',
        fn: (s) => s.exec({ type: 'transform', ids: Object.keys(s.project.elements), transform: { kind: 'translate', d: { x: 0.5, y: -0.25 } } }),
      },
      {
        nome: 'mover edificação',
        fn: (s) => s.exec({ type: 'transform', ids: Object.keys(s.project.elements), transform: { kind: 'translate', d: { x: 3, y: 2 } } }),
      },
      {
        nome: 'largura de borda',
        fn: (s) => {
          const base = s.project.beamTypes!['bt_conc_20x50']!;
          s.exec({ type: 'upsertBeamType', beamType: { ...base, width: 0.4 } });
        },
      },
      {
        nome: 'largura interna',
        fn: (s) => {
          const base = s.project.beamTypes!['bt_conc_20x50']!;
          s.transaction('largura interna', () => {
            s.exec({ type: 'upsertBeamType', beamType: { ...base, id: 'bt_w40', width: 0.4 } });
            s.exec({ type: 'updateElements', ids: ['M'], patch: { typeId: 'bt_w40' } });
          });
        },
      },
    ];
    for (const caso of casos) {
      const s = casaLaje();
      const antes = JSON.stringify(s.project);
      caso.fn(s);
      conferirProjeto(s);
      const depois = JSON.stringify(s.project);
      s.undo();
      expect(JSON.stringify(s.project), `${caso.nome}: desfazer`).toBe(antes);
      s.redo();
      expect(JSON.stringify(s.project), `${caso.nome}: refazer`).toBe(depois);
    }
  });

  it('4 e fluidez: num projeto grande só o grupo afetado recalcula uma vez por lote; selecionar e inserir longe não recalculam', () => {
    const p = createEmptyProject('Laje grande — correções');
    const elements: Record<Id, Element> = {};
    let order = 1;
    for (let i = 0; i < 1200; i++) {
      elements[`w_${i}`] = {
        ...makeWall({
          id: `w_${i}`,
          typeId: p.defaults.wallTypeId,
          levelId: 'lv_0',
          a: { x: -80 - (i % 40), y: -80 - Math.floor(i / 40) },
          b: { x: -79 - (i % 40), y: -80 - Math.floor(i / 40) },
        }),
        order: order++,
      };
    }
    for (let i = 1; i < 10; i++) {
      const id = `v_${i}`;
      elements[id] = { ...reto(id, i * 4, 0, i * 4, 20), order: order++ } as Beam;
      const idB = `vb_${i}`;
      elements[idB] = { ...reto(idB, 100 + i * 4, 0, 100 + i * 4, 20), order: order++ } as Beam;
    }
    for (let i = 1; i < 5; i++) {
      const id = `h_${i}`;
      elements[id] = { ...reto(id, 0, i * 4, 40, i * 4), order: order++ } as Beam;
      const idB = `hb_${i}`;
      elements[idB] = { ...reto(idB, 100, i * 4, 140, i * 4), order: order++ } as Beam;
    }
    elements.laje_a = { ...makeSlab({ id: 'laje_a', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 40, 20), marca: 'LJ1' }), order: order++ };
    elements.laje_b = { ...makeSlab({ id: 'laje_b', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(100, 0, 140, 20), marca: 'LJ2' }), order: order++ };
    p.elements = elements;
    p.nextOrder = order;
    const s = new ProjectStore(p);
    s.exec({ type: 'splitSlabByBeams', id: 'laje_a' });
    s.exec({ type: 'splitSlabByBeams', id: 'laje_b' });
    const grupoA = paineis(s).filter((x) => x.grupoLancamento === 'gl_laje_a');
    const grupoB = paineis(s).filter((x) => x.grupoLancamento === 'gl_laje_b');
    expect(grupoA).toHaveLength(50);
    expect(grupoB).toHaveLength(50);
    const refsB = new Map(grupoB.map((x) => [x.id, x] as const));
    zerarEstatisticasPaineisLaje();
    const t0 = performance.now();
    for (let i = 0; i < 50; i++) {
      const alvo = grupoA[i]!;
      expect(alvo.apoiosBorda?.length).toBe(alvo.boundary.length);
    }
    s.exec({ type: 'addBeam', beam: reto('longe', 300, 300, 310, 300) });
    expect(estatisticasPaineisLaje().calculos).toBe(0);
    s.exec({
      type: 'batch',
      commands: [
        { type: 'updateElements', ids: ['v_5'], patch: { a: { x: 20.5, y: 0 }, b: { x: 20.5, y: 20 } } },
        { type: 'updateElements', ids: ['v_5'], patch: { a: { x: 21, y: 0 }, b: { x: 21, y: 20 } } },
      ],
    });
    expect(estatisticasPaineisLaje().calculos).toBe(1);
    for (const [id, ref] of refsB) expect(s.project.elements[id]).toBe(ref);
    s.exec({ type: 'updateElements', ids: ['h_2'], patch: { a: { x: 0, y: 9 }, b: { x: 40, y: 9 } } });
    expect(estatisticasPaineisLaje().calculos).toBe(2);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(4000);
  });
});
