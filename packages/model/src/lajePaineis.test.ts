import { describe, expect, it } from 'vitest';
import { boxOf, intersection, multiArea, type MultiPolygon, type Vec2 } from '@hestia/geom';
import {
  ProjectStore,
  createEmptyProject,
  dividirLajePorVigas,
  makeBeam,
  makeLevel,
  makeSlab,
  type Beam,
  type Project,
  type Slab,
} from './index.ts';

const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

const reto = (id: string, ax: number, ay: number, bx: number, by: number, extra: Partial<Beam> = {}): Omit<Beam, 'order'> =>
  makeBeam({ id, typeId: 'bt_conc_20x50', levelId: 'lv_0', a: { x: ax, y: ay }, b: { x: bx, y: by }, ...extra });

function projeto(vigas: Array<Omit<Beam, 'order'>>, extra?: { levelElevation?: number }): Project {
  const p = createEmptyProject('Laje — painéis');
  if (extra?.levelElevation !== undefined) p.levels = [...p.levels, makeLevel({ id: 'lv_1', name: 'Pavimento 1', elevation: extra.levelElevation })];
  let order = 1;
  for (const v of vigas) p.elements[v.id] = { ...v, order: order++ } as Beam;
  p.nextOrder = order;
  return p;
}

const areaPainel = (p: { boundary: Vec2[]; holes: Vec2[][] }): number => multiArea([[p.boundary, ...p.holes]]);

const paraMulti = (p: { boundary: Vec2[]; holes: Vec2[][] }): MultiPolygon => [[p.boundary, ...p.holes]];

describe('laje dividida pelas vigas', () => {
  it('2x2 vãos: quatro painéis, áreas exatas, sem sobreposição nem buraco', () => {
    const p = projeto([
      reto('v', 3, 0, 3, 4),
      reto('h', 0, 2, 6, 2),
    ]);
    const r = dividirLajePorVigas(p, { boundary: rect(0, 0, 6, 4), typeId: 'ls_mac12', levelId: 'lv_0' });
    expect(r.paineis).toHaveLength(4);
    expect(r.paineis.map((x) => x.marca)).toEqual(['L1', 'L2', 'L3', 'L4']);
    for (const painel of r.paineis) expect(areaPainel(painel)).toBeCloseTo(6, 6);
    expect(r.paineis.reduce((s, x) => s + areaPainel(x), 0)).toBeCloseTo(24, 6);
    // Sem sobreposição: interseção dois a dois é vazia.
    for (let i = 0; i < r.paineis.length; i++) {
      for (let j = i + 1; j < r.paineis.length; j++) {
        expect(multiArea(intersection(paraMulti(r.paineis[i]!), paraMulti(r.paineis[j]!)))).toBeCloseTo(0, 6);
      }
    }
    // As bordas internas encostam no eixo das vigas.
    const eixos = r.paineis.flatMap((x) => x.apoiosBorda.filter((a) => a.tipo === 'eixo').map((a) => a.vigaId));
    expect(new Set(eixos)).toEqual(new Set(['v', 'h']));
  });

  it('viga de borda: painel termina na face de fora', () => {
    const p = projeto([reto('borda', 4, 0, 4, 3)]);
    const r = dividirLajePorVigas(p, { boundary: rect(0, 0, 4, 3), typeId: 'ls_mac12', levelId: 'lv_0' });
    expect(r.paineis).toHaveLength(1);
    const b = boxOf(r.paineis[0]!.boundary);
    expect(b.maxX).toBeCloseTo(4.1, 6);
    expect(areaPainel(r.paineis[0]!)).toBeCloseTo(4.1 * 3, 6);
    expect(r.paineis[0]!.apoiosBorda.some((a) => a.tipo === 'face' && a.vigaId === 'borda')).toBe(true);
  });

  it('contorno que passa menos de meia largura além da face encosta na face de fora (sem faixa estreita)', () => {
    const p = projeto([reto('borda', 4, 0, 4, 3)]);
    const r = dividirLajePorVigas(p, { boundary: rect(0, 0, 4.13, 3), typeId: 'ls_mac12', levelId: 'lv_0' });
    expect(r.paineis).toHaveLength(1);
    expect(boxOf(r.paineis[0]!.boundary).maxX).toBeCloseTo(4.1, 6);
  });

  it('balanço de um lado e em canto', () => {
    const p = projeto([
      reto('borda', 5, 0, 5, 4),
      reto('topo', 0, 3, 5, 3),
    ]);
    // Laje 6 x 4 com vigas de borda em x=5 e y=3: sobra em balanço à direita e em cima.
    const r = dividirLajePorVigas(p, { boundary: rect(0, 0, 6, 4), typeId: 'ls_mac12', levelId: 'lv_0' });
    const areas = r.paineis.map((x) => areaPainel(x)).sort((a, b) => a - b);
    // Painéis: 5x3=15, 5x1=5 e o balanço direito 1x4=4 (em 5+6, 0..4).
    expect(r.paineis).toHaveLength(3);
    expect(areas).toEqual([4, 5, 15]);
    expect(areas.reduce((s, x) => s + x, 0)).toBeCloseTo(24, 6);
    const balanco = r.paineis.find((x) => Math.abs(boxOf(x.boundary).minX - 5) < 1e-6 && Math.abs(boxOf(x.boundary).maxX - 6) < 1e-6);
    expect(balanco).toBeDefined();
    expect(boxOf(balanco!.boundary).maxX).toBeCloseTo(6, 6);
    expect(balanco!.apoiosBorda.some((a) => a.tipo === 'livre')).toBe(true);
    expect(balanco!.apoiosBorda.some((a) => a.tipo === 'eixo' && a.vigaId === 'borda')).toBe(true);
    expect(r.paineis.every((x) => x.apoiosBorda.some((a) => a.tipo === 'livre'))).toBe(true);
  });

  it('viga que morre no meio do vão não divide e devolve aviso com o id', () => {
    const p = projeto([reto('morta', 0, 2, 3, 2)]);
    const r = dividirLajePorVigas(p, { boundary: rect(0, 0, 6, 4), typeId: 'ls_mac12', levelId: 'lv_0' });
    expect(r.paineis).toHaveLength(1);
    expect(areaPainel(r.paineis[0]!)).toBeCloseTo(24, 6);
    expect(r.ignoradas.find((x) => x.id === 'morta')?.motivo).toBe('extremidade-livre');
  });

  it('só divide vigas com o topo na altura da laje (nível, zOffset e espessura)', () => {
    const p = projeto([reto('outro_nivel', 3, 0, 3, 4, { levelId: 'lv_1' }), reto('acima', 3, 0, 3, 4, { zOffset: 1 })]);
    const r = dividirLajePorVigas(p, { boundary: rect(0, 0, 6, 4), typeId: 'ls_mac12', levelId: 'lv_0' });
    expect(r.paineis).toHaveLength(1);
    expect(r.ignoradas.map((x) => x.motivo)).toEqual(['altura', 'altura']);
    // zOffset dentro da espessura da laje (topo em −0,05 m) divide.
    const dentro = projeto([reto('na_espessura', 3, 0, 3, 4, { zOffset: -0.05 })]);
    expect(dividirLajePorVigas(dentro, { boundary: rect(0, 0, 6, 4), typeId: 'ls_mac12', levelId: 'lv_0' }).paineis).toHaveLength(2);
  });

  it('furo vai para o painel onde cai e furo sobre a viga se divide entre os painéis', () => {
    const p = projeto([reto('v', 3, 0, 3, 4)]);
    const r = dividirLajePorVigas(p, {
      boundary: rect(0, 0, 6, 4),
      holes: [rect(1, 1, 2, 2)],
      typeId: 'ls_mac12',
      levelId: 'lv_0',
    });
    expect(r.paineis).toHaveLength(2);
    const areas = r.paineis.map((x) => areaPainel(x)).sort((a, b) => a - b);
    expect(areas).toEqual([11, 12].map((x) => expect.closeTo(x, 6)));
    expect(r.paineis.flatMap((x) => x.holes)).toHaveLength(1);
    const sobre = dividirLajePorVigas(p, {
      boundary: rect(0, 0, 6, 4),
      holes: [rect(2.5, 1, 3.5, 2)],
      typeId: 'ls_mac12',
      levelId: 'lv_0',
    });
    expect(sobre.paineis).toHaveLength(2);
    for (const painel of sobre.paineis) expect(areaPainel(painel)).toBeCloseTo(11.5, 6);
  });

  it('contorno em L: vigas nas duas alas dividem sem invadir a outra ala', () => {
    const p = projeto([
      reto('v_ala', 3, 0, 3, 2),
      reto('h_ala', 0, 4, 2, 4),
    ]);
    const L = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 2 }, { x: 2, y: 2 }, { x: 2, y: 6 }, { x: 0, y: 6 }];
    const r = dividirLajePorVigas(p, { boundary: L, typeId: 'ls_mac12', levelId: 'lv_0' });
    expect(r.paineis).toHaveLength(3);
    const areas = r.paineis.map((x) => areaPainel(x)).sort((a, b) => a - b);
    expect(areas).toEqual([4, 6, 10].map((x) => expect.closeTo(x, 6)));
    expect(r.paineis.reduce((s, x) => s + areaPainel(x), 0)).toBeCloseTo(20, 6);
  });

  it('justify lateral usa o centro real da seção, não a linha a-b', () => {
    const p = projeto([reto('lateral', 3, 0, 3, 4, { justify: 'left' })]);
    const r = dividirLajePorVigas(p, { boundary: rect(0, 0, 6, 4), typeId: 'ls_mac12', levelId: 'lv_0' });
    expect(r.paineis).toHaveLength(2);
    const areas = r.paineis.map((x) => areaPainel(x)).sort((a, b) => a - b);
    expect(areas[0]).toBeCloseTo(2.9 * 4, 6);
    expect(areas[1]).toBeCloseTo((6 - 2.9) * 4, 6);
  });

  it('contorno sem vigas é uma laje inteira e a opção desliga a divisão', () => {
    const vazio = projeto([]);
    const r0 = dividirLajePorVigas(vazio, { boundary: rect(0, 0, 6, 4), typeId: 'ls_mac12', levelId: 'lv_0' });
    expect(r0.paineis).toHaveLength(1);
    expect(areaPainel(r0.paineis[0]!)).toBeCloseTo(24, 6);
    const comVigas = projeto([reto('v', 3, 0, 3, 4)]);
    const desligado = dividirLajePorVigas(comVigas, { boundary: rect(0, 0, 6, 4), typeId: 'ls_mac12', levelId: 'lv_0', dividir: false });
    expect(desligado.paineis).toHaveLength(1);
    expect(desligado.paineis[0]!.apoiosBorda.every((a) => a.tipo === 'livre')).toBe(true);
  });

  it('viga inclinada em planta e viga curva dividem sem painel errado', () => {
    // Inclinada: diagonal de um quadrado passando pelo centro (dois lados com laje).
    const inclinada = projeto([reto('diag', 0, 0, 4, 4)]);
    const r1 = dividirLajePorVigas(inclinada, { boundary: rect(0, 0, 4, 4), typeId: 'ls_mac12', levelId: 'lv_0' });
    expect(r1.paineis).toHaveLength(2);
    for (const painel of r1.paineis) expect(areaPainel(painel)).toBeCloseTo(8, 5);
    // Curva: arco vertical com flecha 1 m, de (2,0) a (2,4), dentro de 6x4.
    const curva = projeto([reto('arco', 2, 0, 2, 4, { sag: 1 })]);
    const r2 = dividirLajePorVigas(curva, { boundary: rect(0, 0, 6, 4), typeId: 'ls_mac12', levelId: 'lv_0' });
    expect(r2.paineis).toHaveLength(2);
    expect(r2.paineis.reduce((s, x) => s + areaPainel(x), 0)).toBeCloseTo(24, 4);
    for (const painel of r2.paineis) expect(areaPainel(painel)).toBeGreaterThan(1);
  });

  it('comando divide laje existente mantendo tipo, armadura e furos, e desfaz num único passo', () => {
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'addBeam', beam: reto('v', 3, 0, 3, 4) });
    s.exec({ type: 'addBeam', beam: reto('h', 0, 2, 6, 2) });
    const armadura = [{ papel: 'malha' as const, direcao: 'x' as const, face: 'inferior' as const, bitolaMm: 8, espacamentoCm: 20 }];
    s.exec({
      type: 'addSlab',
      slab: makeSlab({
        id: 'laje',
        typeId: 'ls_mac12',
        levelId: 'lv_0',
        boundary: rect(0, 0, 6, 4),
        holes: [rect(4.5, 0.5, 5, 1)],
        armadura,
        mark: 'LJ1',
      }),
    });
    const antes = JSON.stringify(s.project);
    s.exec({ type: 'splitSlabByBeams', id: 'laje' });
    const slabs = Object.values(s.project.elements).filter((e): e is Slab => e.kind === 'slab');
    expect(slabs).toHaveLength(4);
    expect(slabs.every((x) => x.typeId === 'ls_mac12')).toBe(true);
    expect(slabs.every((x) => x.armadura?.length === 1)).toBe(true);
    expect(slabs.map((x) => x.mark).sort()).toEqual(['L1', 'L2', 'L3', 'L4']);
    expect(new Set(slabs.map((x) => x.grupoLancamento)).size).toBe(1);
    expect(slabs.flatMap((x) => x.holes ?? [])).toHaveLength(1);
    expect(slabs.every((x) => (x.apoiosBorda?.length ?? 0) === x.boundary.length)).toBe(true);
    expect(s.undoLabel).toBe('Dividir laje pelas vigas');
    s.undo();
    expect(JSON.stringify(s.project)).toBe(antes);
  });

  it('comando cria painéis de contorno livre e um único desfazer remove todos', () => {
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'addBeam', beam: reto('v', 3, 0, 3, 4) });
    s.exec({ type: 'addBeam', beam: reto('h', 0, 2, 6, 2) });
    const template = makeSlab({ id: 's1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 6, 4) });
    s.exec({ type: 'splitSlabByBeams', slab: template });
    expect(Object.values(s.project.elements).filter((e) => e.kind === 'slab')).toHaveLength(4);
    s.undo();
    expect(Object.values(s.project.elements).filter((e) => e.kind === 'slab')).toHaveLength(0);
    s.redo();
    expect(Object.values(s.project.elements).filter((e) => e.kind === 'slab')).toHaveLength(4);
  });

  it('espelhar e copiar painel mantêm apoios nas bordas certas e os campos opcionais', () => {
    const s = new ProjectStore(createEmptyProject());
    for (const id of ['v_face', 'v_eixo', 'v_borda']) {
      s.exec({ type: 'addBeam', beam: reto(id, 0, 0, 4, 0) });
    }
    s.exec({
      type: 'addSlab',
      slab: makeSlab({
        id: 'p',
        typeId: 'ls_mac12',
        levelId: 'lv_0',
        boundary: rect(0, 0, 4, 3),
        holes: [rect(1, 1, 2, 2)],
        armadura: [{ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, espacamentoCm: 20 }],
        mark: 'L1',
        grupoLancamento: 'gl_teste',
        balanco: true,
        apoiosBorda: [
          { borda: 0, tipo: 'face', vigaId: 'v_face' },
          { borda: 1, tipo: 'livre' },
          { borda: 2, tipo: 'eixo', vigaId: 'v_eixo' },
          { borda: 3, tipo: 'face', vigaId: 'v_borda' },
        ],
      }),
    });
    s.exec({
      type: 'transform',
      ids: ['p', 'v_face', 'v_eixo', 'v_borda'],
      transform: { kind: 'mirror', a: { x: 0, y: 0 }, b: { x: 0, y: 1 } },
      copy: { idMap: { p: 'pm', v_face: 'v_face_c', v_eixo: 'v_eixo_c', v_borda: 'v_borda_c' } },
    });
    const copia = s.project.elements.pm as Slab;
    expect(copia.apoiosBorda).toEqual([
      { borda: 0, tipo: 'eixo', vigaId: 'v_eixo_c' },
      { borda: 1, tipo: 'livre' },
      { borda: 2, tipo: 'face', vigaId: 'v_face_c' },
      { borda: 3, tipo: 'face', vigaId: 'v_borda_c' },
    ]);
    expect(copia.grupoLancamento).toBe('gl_pm');
    expect(copia.balanco).toBe(true);
    expect(copia.holes).toHaveLength(1);
    expect(copia.armadura).toHaveLength(1);
    const origem = s.project.elements.p as Slab;
    expect(origem.apoiosBorda?.[0]).toEqual({ borda: 0, tipo: 'face', vigaId: 'v_face' });
    expect(origem.grupoLancamento).toBe('gl_teste');
  });

  it('200 vigas dividem em menos de 100 ms', () => {
    const vigas: Array<Omit<Beam, 'order'>> = [];
    for (let i = 0; i < 200; i++) vigas.push(reto(`v${i}`, i + 1.5, 0, i + 1.5, 4));
    const p = projeto(vigas);
    const boundary = rect(0, 0, 202, 4);
    // Aquece o módulo e mede o cálculo puro.
    dividirLajePorVigas(p, { boundary, typeId: 'ls_mac12', levelId: 'lv_0' });
    const t0 = performance.now();
    const r = dividirLajePorVigas(p, { boundary, typeId: 'ls_mac12', levelId: 'lv_0' });
    const ms = performance.now() - t0;
    expect(r.paineis).toHaveLength(201);
    console.log(`[fluidez] lajePaineis 200 vigas: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(100);
  });
});
