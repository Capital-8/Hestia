import { describe, expect, it } from 'vitest';
import { boxOf, multiArea, type Vec2 } from '@hestia/geom';
import {
  ProjectStore,
  createEmptyProject,
  dividirLajePorVigas,
  estatisticasPaineisLaje,
  isSlab,
  makeBeam,
  makeSlab,
  zerarEstatisticasPaineisLaje,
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

function projeto(vigas: Array<Omit<Beam, 'order'>>, larguras?: Record<string, number>): Project {
  const p = createEmptyProject('Laje — acertos');
  if (larguras) {
    const base = p.beamTypes?.['bt_conc_20x50'];
    if (base) {
      p.beamTypes ??= {};
      for (const [tipo, width] of Object.entries(larguras)) {
        p.beamTypes[tipo] = { ...base, id: tipo, width };
      }
    }
  }
  let order = 1;
  for (const v of vigas) p.elements[v.id] = { ...v, order: order++ } as Beam;
  p.nextOrder = order;
  return p;
}

const areaPainel = (p: { boundary: Vec2[]; holes: Vec2[][] }): number => multiArea([[p.boundary, ...p.holes]]);

const casaLaje8x4 = (): { store: ProjectStore; vigas: Array<Omit<Beam, 'order'>> } => {
  const vigas = [
    reto('borda_esq', 0, 0, 0, 4),
    reto('borda_dir', 8, 0, 8, 4),
    reto('borda_baixo', 0, 0, 8, 0),
    reto('borda_cima', 0, 4, 8, 4),
    reto('meio', 4, 0, 4, 4),
  ];
  const s = new ProjectStore(createEmptyProject('Laje 8x4'));
  for (const v of vigas) s.exec({ type: 'addBeam', beam: v });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'laje', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 8, 4) }) });
  return { store: s, vigas };
};

describe('laje dividida: acertos de canto, borda, marca, balanço e apoios', () => {
  it('1 e 2: contorno externo é o retângulo pelas faces de fora, 4 pontos e sem borda livre falsa', () => {
    const p = projeto([
      reto('borda_esq', 0, 0, 0, 4),
      reto('borda_dir', 8, 0, 8, 4),
      reto('borda_baixo', 0, 0, 8, 0),
      reto('borda_cima', 0, 4, 8, 4),
      reto('meio', 4, 0, 4, 4),
    ]);
    const r = dividirLajePorVigas(p, { boundary: rect(0, 0, 8, 4), typeId: 'ls_mac12', levelId: 'lv_0' });
    expect(r.paineis).toHaveLength(2);
    expect(r.paineis.reduce((s, x) => s + areaPainel(x), 0)).toBeCloseTo(8.2 * 4.2, 6);
    for (const painel of r.paineis) {
      expect(painel.boundary).toHaveLength(4);
      // Nada passa das faces de fora.
      for (const q of painel.boundary) {
        expect(q.x).toBeGreaterThanOrEqual(-0.1 - 1e-6);
        expect(q.x).toBeLessThanOrEqual(8.1 + 1e-6);
        expect(q.y).toBeGreaterThanOrEqual(-0.1 - 1e-6);
        expect(q.y).toBeLessThanOrEqual(4.1 + 1e-6);
      }
      const tipos = painel.apoiosBorda.map((a) => a.tipo);
      expect(tipos.filter((x) => x === 'face')).toHaveLength(3);
      expect(tipos.filter((x) => x === 'eixo')).toHaveLength(1);
      expect(tipos.filter((x) => x === 'livre')).toHaveLength(0);
      expect(painel.apoiosBorda.every((a) => a.borda >= 0 && a.borda < painel.boundary.length)).toBe(true);
      expect(painel.apoiosBorda.every((a) => a.tipo === 'livre' || (a.vigaId !== undefined && p.elements[a.vigaId]!.kind === 'beam'))).toBe(true);
    }
  });

  it('1: canto em L (entra e sai) fecha pelas faces de fora, inclusive reentrante', () => {
    const L = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 2 }, { x: 2, y: 2 }, { x: 2, y: 6 }, { x: 0, y: 6 }];
    const p = projeto([
      reto('e0', 0, 0, 6, 0),
      reto('e1', 6, 0, 6, 2),
      reto('e2', 6, 2, 2, 2),
      reto('e3', 2, 2, 2, 6),
      reto('e4', 2, 6, 0, 6),
      reto('e5', 0, 6, 0, 0),
    ]);
    const r = dividirLajePorVigas(p, { boundary: L, typeId: 'ls_mac12', levelId: 'lv_0' });
    expect(r.paineis).toHaveLength(1);
    const painel = r.paineis[0]!;
    expect(painel.boundary).toHaveLength(6);
    expect(areaPainel(painel)).toBeCloseTo(22.44, 6);
    expect(painel.apoiosBorda.every((a) => a.tipo === 'face')).toBe(true);
    const b = boxOf(painel.boundary);
    expect(b.minX).toBeCloseTo(-0.1, 6);
    expect(b.maxX).toBeCloseTo(6.1, 6);
    expect(b.minY).toBeCloseTo(-0.1, 6);
    expect(b.maxY).toBeCloseTo(6.1, 6);
  });

  it('1: vigas de larguras diferentes fecham as faces de fora sem dente', () => {
    const p = projeto(
      [
        reto('esq', 0, 0, 0, 3, { typeId: 'bt_w30' }),
        reto('dir', 4, 0, 4, 3, { typeId: 'bt_w30' }),
        reto('baixo', 0, 0, 4, 0),
        reto('cima', 0, 3, 4, 3),
      ],
      { bt_w30: 0.3 },
    );
    const r = dividirLajePorVigas(p, { boundary: rect(0, 0, 4, 3), typeId: 'ls_mac12', levelId: 'lv_0' });
    expect(r.paineis).toHaveLength(1);
    const painel = r.paineis[0]!;
    expect(painel.boundary).toHaveLength(4);
    expect(areaPainel(painel)).toBeCloseTo(4.3 * 3.2, 6);
    const b = boxOf(painel.boundary);
    expect(b.minX).toBeCloseTo(-0.15, 6);
    expect(b.maxX).toBeCloseTo(4.15, 6);
    expect(b.minY).toBeCloseTo(-0.1, 6);
    expect(b.maxY).toBeCloseTo(3.1, 6);
  });

  it('1: encontro em ângulo diferente de 90 graus e larguras diferentes não passa da face de fora', () => {
    const tri = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 2, y: 3 }];
    const p = projeto([
      reto('a', 0, 0, 6, 0),
      reto('b', 0, 0, 2, 3, { typeId: 'bt_w15' }),
      reto('c', 6, 0, 2, 3),
    ], { bt_w15: 0.15 });
    const r = dividirLajePorVigas(p, { boundary: tri, typeId: 'ls_mac12', levelId: 'lv_0' });
    expect(r.paineis).toHaveLength(1);
    const painel = r.paineis[0]!;
    expect(painel.boundary).toHaveLength(3);
    expect(painel.apoiosBorda.every((a) => a.tipo === 'face')).toBe(true);
    expect(areaPainel(painel)).toBeGreaterThan(9);
    // Distância assinada (positiva para dentro) não pode ficar além da face de fora (−meia largura).
    const vigas = [
      { a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, half: 0.1 },
      { a: { x: 0, y: 0 }, b: { x: 2, y: 3 }, half: 0.075 },
      { a: { x: 6, y: 0 }, b: { x: 2, y: 3 }, half: 0.1 },
    ];
    const centro = { x: (0 + 6 + 2) / 3, y: (0 + 0 + 3) / 3 };
    for (const q of painel.boundary) {
      for (const v of vigas) {
        const dx = v.b.x - v.a.x;
        const dy = v.b.y - v.a.y;
        const len = Math.hypot(dx, dy);
        const sinal = dx * (centro.y - v.a.y) - dy * (centro.x - v.a.x) >= 0 ? 1 : -1;
        const dist = (sinal * (dx * (q.y - v.a.y) - dy * (q.x - v.a.x))) / len;
        expect(dist).toBeGreaterThanOrEqual(-v.half - 1e-5);
      }
    }
  });

  it('1: viga que termina na face ou no eixo da outra fecha o canto sem passar da face', () => {
    for (const inicioY of [0.1, 0]) {
      const p = projeto([
        reto('baixo', 0, 0, 4, 0),
        reto('esq', 0, inicioY, 0, 3),
      ]);
      const r = dividirLajePorVigas(p, { boundary: rect(0, 0, 4, 3), typeId: 'ls_mac12', levelId: 'lv_0' });
      expect(r.paineis).toHaveLength(1);
      const painel = r.paineis[0]!;
      expect(areaPainel(painel)).toBeCloseTo(4.1 * 3.1, 6);
      expect(painel.apoiosBorda.some((a) => a.tipo === 'face' && a.vigaId === 'esq')).toBe(true);
      expect(painel.apoiosBorda.some((a) => a.tipo === 'face' && a.vigaId === 'baixo')).toBe(true);
      const b = boxOf(painel.boundary);
      expect(b.minX).toBeCloseTo(-0.1, 6);
      expect(b.minY).toBeCloseTo(-0.1, 6);
      expect(b.maxX).toBeCloseTo(4, 6);
      expect(b.maxY).toBeCloseTo(3, 6);
    }
  });

  it('3: repetir a divisão num painel já dividido é idempotente e mantém o eixo da viga do meio', () => {
    const { store } = casaLaje8x4();
    store.exec({ type: 'splitSlabByBeams', id: 'laje' });
    expect(Object.values(store.project.elements).filter(isSlab)).toHaveLength(2);
    const painel = store.project.elements.laje as Slab;
    expect(boxOf(painel.boundary).maxX).toBeCloseTo(4, 6);
    const antes = JSON.stringify(store.project);
    const versao = store.version;
    store.exec({ type: 'splitSlabByBeams', id: 'laje' });
    expect(JSON.stringify(store.project)).toBe(antes);
    expect(store.version).toBe(versao);
    // Um único desfazer volta para a laje inteira (não entrou passo novo).
    store.undo();
    const lajes = Object.values(store.project.elements).filter(isSlab);
    expect(lajes).toHaveLength(1);
    expect(lajes[0]!.id).toBe('laje');
    expect(lajes[0]!.boundary).toHaveLength(4);
    expect(boxOf(lajes[0]!.boundary).maxX).toBeCloseTo(8, 6);
  });

  it('3: dividir de novo um painel considera a laje vizinha do mesmo nível e não vai para a face', () => {
    const { store } = casaLaje8x4();
    store.exec({ type: 'splitSlabByBeams', id: 'laje' });
    const esq = store.project.elements.laje as Slab;
    const r = dividirLajePorVigas(store.project, {
      boundary: esq.boundary,
      holes: esq.holes,
      typeId: esq.typeId,
      levelId: esq.levelId,
      heightOffset: esq.heightOffset,
      grupoLancamento: esq.grupoLancamento,
    });
    expect(r.paineis).toHaveLength(1);
    expect(boxOf(r.paineis[0]!.boundary).maxX).toBeCloseTo(4, 6);
    expect(r.paineis[0]!.apoiosBorda.filter((a) => a.tipo === 'eixo')).toHaveLength(1);
    expect(r.paineis[0]!.apoiosBorda.some((a) => a.tipo === 'livre')).toBe(false);
  });

  it('4: marca estrutural única por projeto; primeiro painel mantém a original e os outros usam as livres', () => {
    const s = new ProjectStore(createEmptyProject('Marcas'));
    s.exec({ type: 'addBeam', beam: reto('v1', 2, 0, 2, 4) });
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 's1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 4, 4), marca: 'L7', mark: 'LJ1' }) });
    s.exec({ type: 'splitSlabByBeams', id: 's1' });
    const p1 = s.project.elements.s1 as Slab;
    const p2 = s.project.elements.s1_2 as Slab;
    expect(p1.marca).toBe('L7');
    expect(p2.marca).toBe('LJ1');
    expect(p1.mark).toBe('L1');
    expect(p2.mark).toBe('L2');

    s.exec({ type: 'addBeam', beam: reto('v2', 2, 10, 2, 14) });
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 's2', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 10, 4, 14) }) });
    s.exec({ type: 'splitSlabByBeams', id: 's2' });
    const p3 = s.project.elements.s2 as Slab;
    const p4 = s.project.elements.s2_2 as Slab;
    expect(p3.marca).toBe('LJ2');
    expect(p4.marca).toBe('LJ3');
    const marcas = [p1, p2, p3, p4].map((x) => x.marca);
    expect(new Set(marcas).size).toBe(4);
    const marks = [p1, p2, p3, p4].map((x) => x.mark);
    expect(new Set(marks).size).toBe(4);
    // A tabela de ferros/desenho lê `marca`, nunca o mark genérico repetido.
    expect(p1.marca).not.toBe(p2.marca);
  });

  it('5: balanço de canto com dois eixos e balanço corrido dividido por vigas que avançam', () => {
    // Canto: duas vigas internas em L deixam o canto superior direito em balanço apoiado em dois eixos.
    const pCanto = projeto([reto('v', 4, 0, 4, 4), reto('h', 0, 4, 4, 4)]);
    const rCanto = dividirLajePorVigas(pCanto, { boundary: rect(0, 0, 6, 6), typeId: 'ls_mac12', levelId: 'lv_0' });
    const canto = rCanto.paineis.find((x) => boxOf(x.boundary).maxX > 5.9 && boxOf(x.boundary).maxY > 5.9)!;
    expect(canto).toBeDefined();
    expect(new Set(canto.apoiosBorda.filter((a) => a.tipo === 'eixo').map((a) => a.vigaId)).size).toBe(2);
    expect(canto.apoiosBorda.some((a) => a.tipo === 'livre')).toBe(true);
    expect(canto.balanco).toBe(true);

    // Corrido: viga de apoio em x=3 e vigas que avançam até a borda livre dividem o balanço em faixas.
    const pCorrido = projeto([
      reto('apoio', 3, 0, 3, 4),
      reto('avanca1', 3, 1.3333333333333333, 6, 1.3333333333333333),
      reto('avanca2', 3, 2.6666666666666665, 6, 2.6666666666666665),
    ]);
    const rCorrido = dividirLajePorVigas(pCorrido, { boundary: rect(0, 0, 6, 4), typeId: 'ls_mac12', levelId: 'lv_0' });
    const faixas = rCorrido.paineis.filter((x) => boxOf(x.boundary).minX >= 3 - 1e-6);
    expect(faixas).toHaveLength(3);
    for (const faixa of faixas) {
      expect(faixa.balanco).toBe(true);
      expect(faixa.apoiosBorda.some((a) => a.tipo === 'livre')).toBe(true);
    }
    expect(faixas.some((x) => new Set(x.apoiosBorda.filter((a) => a.tipo === 'eixo').map((a) => a.vigaId)).size >= 2)).toBe(true);
  });

  it('6: editar contorno ou apagar/mover viga limpa apoios velhos no mesmo comando', () => {
    const montar = (): ProjectStore => {
      const s = new ProjectStore(createEmptyProject('Apoios'));
      s.exec({ type: 'addBeam', beam: reto('v', 2, 0, 2, 4) });
      s.exec({ type: 'addSlab', slab: makeSlab({ id: 'laje', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 4, 4) }) });
      s.exec({ type: 'splitSlabByBeams', id: 'laje' });
      return s;
    };
    const valido = (p: Project, slab: Slab): void => {
      for (const a of slab.apoiosBorda ?? []) {
        expect(a.borda).toBeGreaterThanOrEqual(0);
        expect(a.borda).toBeLessThan(slab.boundary.length);
        if (a.tipo !== 'livre') expect(a.vigaId && p.elements[a.vigaId]?.kind === 'beam').toBe(true);
      }
    };

    // Editar contorno: nenhum índice de borda inválido.
    const s1 = montar();
    s1.exec({ type: 'updateElements', ids: ['laje'], patch: { boundary: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 2 }] } });
    const editado = s1.project.elements.laje as Slab;
    expect(editado.apoiosBorda).toBeUndefined();
    valido(s1.project, editado);

    // Apagar viga: nenhum apoio aponta para viga apagada.
    const s2 = montar();
    s2.exec({ type: 'deleteElements', ids: ['v'] });
    for (const e of Object.values(s2.project.elements).filter(isSlab)) {
      expect((e.apoiosBorda ?? []).some((a) => a.vigaId === 'v')).toBe(false);
      valido(s2.project, e);
    }

    // Mover viga por transformação: apoios antigos deixam de apontar para ela.
    const s3 = montar();
    s3.exec({ type: 'transform', ids: ['v'], transform: { kind: 'translate', d: { x: 5, y: 0 } } });
    for (const e of Object.values(s3.project.elements).filter(isSlab)) {
      expect((e.apoiosBorda ?? []).some((a) => a.vigaId === 'v')).toBe(false);
      valido(s3.project, e);
    }

    // Mover viga por edição de propriedades: mesmo cuidado no mesmo comando.
    const s4 = montar();
    s4.exec({ type: 'updateElements', ids: ['v'], patch: { a: { x: 7, y: 0 }, b: { x: 7, y: 4 } } });
    for (const e of Object.values(s4.project.elements).filter(isSlab)) {
      expect((e.apoiosBorda ?? []).some((a) => a.vigaId === 'v')).toBe(false);
      valido(s4.project, e);
    }
  });

  it('6: editar propriedades de um painel em projeto grande não recalcula a divisão nem mexe nos outros', () => {
    const s = new ProjectStore(createEmptyProject('Apoios — fluidez'));
    for (let i = 0; i < 19; i++) {
      const x = 5 * (i + 1);
      s.exec({ type: 'addBeam', beam: reto(`v_${x}`, x, 0, x, 20) });
    }
    for (let i = 1; i < 4; i++) {
      const y = 5 * i;
      s.exec({ type: 'addBeam', beam: reto(`h_${y}`, 0, y, 100, y) });
    }
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 'grande', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 100, 20) }) });
    s.exec({ type: 'splitSlabByBeams', id: 'grande' });
    const paineis = Object.values(s.project.elements).filter(isSlab);
    expect(paineis.length).toBe(80);
    const ids = paineis.map((x) => x.id);
    const alvo = ids[10]!;
    const outros = new Map(ids.filter((id) => id !== alvo).map((id) => [id, s.project.elements[id]!]));
    zerarEstatisticasPaineisLaje();
    const t0 = performance.now();
    s.exec({ type: 'updateElements', ids: [alvo], patch: { boundary: (s.project.elements[alvo] as Slab).boundary.slice(0, 3) } });
    const ms = performance.now() - t0;
    expect(estatisticasPaineisLaje().calculos).toBe(0);
    for (const [id, antes] of outros) expect(s.project.elements[id]).toBe(antes);
    expect(ms).toBeLessThan(2000);
  });
});
