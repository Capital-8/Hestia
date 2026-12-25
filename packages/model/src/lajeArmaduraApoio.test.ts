import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import {
  ARMADURA_APOIO_LAJE_INICIAL,
  ARMADURA_BALANCO_LAJE_INICIAL,
  ProjectStore,
  barrasDoElemento,
  createEmptyProject,
  gerarArmaduraEstrutural,
  isSlab,
  makeBeam,
  makeLevel,
  makeSlab,
  tabelaFerrosDoProjeto,
  validarArmaduraBalancoLaje,
  validarArmadurasApoioLaje,
  type ArmaduraBarra,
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

function baseProject(): Project {
  const p = createEmptyProject('laje armadura apoio');
  p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
  p.slabTypes.ls_mac12 = {
    ...p.slabTypes.ls_mac12!,
    estrutural: true,
    recobrimentoMm: 20,
    armadura: [{ papel: 'malha', face: 'inferior', bitolaMm: 8, espacamentoCm: 20, direcao: 'x' }],
  };
  return p;
}

function paineis(p: Project): Slab[] {
  return Object.values(p.elements)
    .filter(isSlab)
    .sort((a, b) => a.id.localeCompare(b.id));
}

function casaInterna(): { store: ProjectStore; esq: Slab; dir: Slab } {
  const s = new ProjectStore(baseProject());
  for (const v of [
    reto('borda_esq', 0, 0, 0, 4),
    reto('borda_dir', 8, 0, 8, 4),
    reto('borda_baixo', 0, 0, 8, 0),
    reto('borda_cima', 0, 4, 8, 4),
    reto('meio', 4, 0, 4, 4),
  ]) {
    s.exec({ type: 'addBeam', beam: v });
  }
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'laje', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 8, 4) }) });
  s.exec({ type: 'splitSlabByBeams', id: 'laje' });
  const [esq, dir] = paineis(s.project);
  return { store: s, esq: esq!, dir: dir! };
}

const barrasSup = (barras: readonly ArmaduraBarra[], bitola: number): ArmaduraBarra[] =>
  barras.filter((b) => b.face === 'superior' && b.bitolaMm === bitola);

describe('laje dividida: armadura sobre viga e do balanço', () => {
  it('1: negativa na viga interna é um conjunto único para os dois painéis (conta e comprimento exatos)', () => {
    const { store, esq, dir } = casaInterna();
    // Item explícito só no painel esquerdo: o vizinho usa o ponto de partida, mas o conjunto é um só.
    const apoio = esq.apoiosBorda!.find((a) => a.vigaId === 'meio')!;
    store.exec({
      type: 'updateElements',
      ids: [esq.id],
      patch: {
        armadurasApoio: [{ borda: apoio.borda, vigaId: 'meio', bitolaMm: 10, espacamentoCm: 25, esquerdaM: 0.75, direitaM: 0.5 }],
      },
    });
    const esq2 = store.project.elements[esq.id] as Slab;
    const dir2 = store.project.elements[dir.id] as Slab;
    const rEsq = gerarArmaduraEstrutural(store.project, esq2);
    const rDir = gerarArmaduraEstrutural(store.project, dir2);
    const deEsq = barrasSup(rEsq.barras, 10);
    const deDir = barrasSup(rDir.barras, 10);
    expect(deEsq).toHaveLength(16);
    // A distribuição vai de face a face das vigas paralelas (y = 0,1 a 3,9): nenhuma barra fica dentro delas.
    for (const b of deEsq) for (const q of b.pontos) expect(q[1] > 0.1 && q[1] < 3.9).toBe(true);
    expect(deDir).toHaveLength(0);
    expect(deEsq.every((b) => Math.abs(b.comprimentoM - 1.25) < 1e-9)).toBe(true);
    // A tabela do projeto conta uma vez só (16 barras de 1,25 m = 20 m).
    const tabela = tabelaFerrosDoProjeto(store.project);
    const posicoes = tabela.grupos.flatMap((g) => g.posicoes).filter((p) => p.bitolaMm === 10 && Math.abs(p.comprimentoUnitarioM - 1.25) < 1e-9);
    expect(posicoes.reduce((s, p) => s + p.quantidadeTotal, 0)).toBe(16);
    expect(posicoes.reduce((s, p) => s + p.comprimentoTotalM, 0)).toBeCloseTo(20, 9);
    expect(barrasDoElemento(store.project, dir2.id).filter((b) => b.face === 'superior' && b.bitolaMm === 10)).toHaveLength(0);
  });

  it('2: balanço tem principal em cima da ponta livre ao painel vizinho com dobra, mais a distribuição', () => {
    const s = new ProjectStore(baseProject());
    for (const v of [
      reto('borda_esq', 0, 0, 0, 4),
      reto('borda_baixo', 0, 0, 5, 0),
      reto('borda_cima', 0, 4, 5, 4),
      reto('apoio', 5, 0, 5, 4),
    ]) {
      s.exec({ type: 'addBeam', beam: v });
    }
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 'laje', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 6, 4) }) });
    s.exec({ type: 'splitSlabByBeams', id: 'laje' });
    const bal = paineis(s.project).find((p) => p.balanco === true)!;
    expect(bal).toBeDefined();
    s.exec({
      type: 'updateElements',
      ids: [bal.id],
      patch: {
        armaduraBalanco: {
          bitolaMm: 10,
          espacamentoCm: 20,
          dentroPainelM: 0.5,
          dobraPontaM: 0.05,
          distBitolaMm: 10,
          distEspacamentoCm: 25,
        },
      },
    });
    const bal2 = s.project.elements[bal.id] as Slab;
    const r = gerarArmaduraEstrutural(s.project, bal2);
    const sup = barrasSup(r.barras, 10);
    const principais = sup.filter((b) => Math.max(...b.pontos.map((q) => q[0])) - Math.min(...b.pontos.map((q) => q[0])) > 1);
    const distribuicao = sup.filter((b) => Math.max(...b.pontos.map((q) => q[0])) - Math.min(...b.pontos.map((q) => q[0])) < 0.01);
    expect(principais).toHaveLength(21);
    for (const b of principais) expect(b.comprimentoM).toBeCloseTo(1.525, 9);
    expect(distribuicao).toHaveLength(5);
    for (const b of distribuicao) expect(b.comprimentoM).toBeCloseTo(3.95, 9);
    // Principal parte da ponta livre (x=6 menos cobrimento 20 mm e meia barra 5 mm) e entra no painel vizinho (x=4,5),
    // com dobra descendo na ponta.
    const rep = principais[0]!;
    expect(Math.max(...rep.pontos.map((q) => q[0]))).toBeCloseTo(5.975, 6);
    expect(Math.min(...rep.pontos.map((q) => q[0]))).toBeCloseTo(4.5, 6);
    const dobra = rep.pontos.reduce((m, q) => Math.min(m, q[2]), Infinity);
    const topo = rep.pontos.reduce((m, q) => Math.max(m, q[2]), -Infinity);
    expect(topo - dobra).toBeCloseTo(0.05, 9);
    expect(dobra).toBeCloseTo(-0.075, 9);
    expect(topo).toBeCloseTo(-0.025, 9);
  });

  it('3: borda em viga externa dobra dentro da viga respeitando o cobrimento', () => {
    const s = new ProjectStore(baseProject());
    s.exec({ type: 'addBeam', beam: reto('borda', 4, 0, 4, 3) });
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 'laje', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 4, 3) }) });
    s.exec({ type: 'splitSlabByBeams', id: 'laje' });
    const slab = paineis(s.project)[0]!;
    const apoio = slab.apoiosBorda!.find((a) => a.tipo === 'face' && a.vigaId === 'borda')!;
    expect(apoio).toBeDefined();
    s.exec({
      type: 'updateElements',
      ids: [slab.id],
      patch: {
        armadurasApoio: [{ borda: apoio.borda, vigaId: 'borda', bitolaMm: 10, espacamentoCm: 20, esquerdaM: 0.8, direitaM: 0 }],
      },
    });
    const slab2 = s.project.elements[slab.id] as Slab;
    const r = gerarArmaduraEstrutural(s.project, slab2);
    const barras = barrasSup(r.barras, 10);
    expect(barras).toHaveLength(16);
    for (const b of barras) expect(b.comprimentoM).toBeCloseTo(0.9, 9);
    const rep = barras[0]!;
    const xs = rep.pontos.map((q) => q[0]);
    const zs = rep.pontos.map((q) => q[2]);
    // Face externa em x=4,1; viga 20x50 de x=3,9 a 4,1 e z=-0,5 a 0; cobrimento 20 mm + raio 5 mm; perna padrão 0,10 m.
    expect(Math.max(...xs)).toBeCloseTo(4.075, 6);
    expect(Math.min(...xs)).toBeCloseTo(3.275, 6);
    expect(Math.min(...zs)).toBeCloseTo(-0.125, 6);
    expect(Math.max(...zs)).toBeCloseTo(-0.025, 6);
    expect(4.1 - Math.max(...xs)).toBeGreaterThanOrEqual(0.02 + 0.005 - 1e-9);
    expect(Math.min(...zs) - -0.5).toBeGreaterThanOrEqual(0.02 + 0.005 - 1e-9);
  });

  it('4: mudança de nível (rebaixo) entre painéis não atravessa; cada lado termina na viga, com aviso', () => {
    const { store, esq, dir } = casaInterna();
    const apoio = esq.apoiosBorda!.find((a) => a.vigaId === 'meio')!;
    store.exec({
      type: 'updateElements',
      ids: [esq.id],
      patch: {
        armadurasApoio: [{ borda: apoio.borda, vigaId: 'meio', bitolaMm: 10, espacamentoCm: 25, esquerdaM: 0.75, direitaM: 0.75 }],
      },
    });
    store.exec({ type: 'updateElements', ids: [dir.id], patch: { heightOffset: -0.3 } });
    const esq2 = store.project.elements[esq.id] as Slab;
    const r = gerarArmaduraEstrutural(store.project, esq2);
    expect(r.avisos.some((a) => a.includes('rebaixo'))).toBe(true);
    const barras = barrasSup(r.barras, 10);
    expect(barras).toHaveLength(32);
    const xsDe = (b: (typeof barras)[number]): number[] => b.pontos.map((q) => q[0]);
    const zsDe = (b: (typeof barras)[number]): number[] => b.pontos.map((q) => q[2]);
    const ladoEsq = barras.filter((b) => Math.max(...xsDe(b)) <= 4.5);
    const ladoDir = barras.filter((b) => Math.max(...xsDe(b)) > 4.5);
    expect(ladoEsq).toHaveLength(16);
    expect(ladoDir).toHaveLength(16);
    for (const b of ladoEsq) {
      expect(b.comprimentoM).toBeCloseTo(0.925, 9);
      expect(Math.min(...xsDe(b))).toBeCloseTo(3.25, 6);
      expect(Math.max(...xsDe(b))).toBeCloseTo(4.075, 6);
      expect(Math.max(...zsDe(b))).toBeCloseTo(-0.025, 6);
      expect(Math.min(...zsDe(b))).toBeCloseTo(-0.125, 6);
    }
    for (const b of ladoDir) {
      expect(b.comprimentoM).toBeCloseTo(0.925, 9);
      expect(Math.min(...xsDe(b))).toBeCloseTo(3.925, 6);
      expect(Math.max(...xsDe(b))).toBeCloseTo(4.75, 6);
      expect(Math.max(...zsDe(b))).toBeCloseTo(-0.325, 6);
      expect(Math.min(...zsDe(b))).toBeCloseTo(-0.425, 6);
    }
    // As pernas dos dois lados ficam em faces opostas (x=4,075 e x=3,925), sem ocupar o mesmo lugar.
    const xFundoEsq = Math.max(...ladoEsq.map((b) => xsDe(b).reduce((m, x, i) => (zsDe(b)[i] === Math.min(...zsDe(b)) ? x : m), 0)));
    const xFundoDir = Math.max(...ladoDir.map((b) => xsDe(b).reduce((m, x, i) => (zsDe(b)[i] === Math.min(...zsDe(b)) ? x : m), 0)));
    expect(Math.abs(xFundoEsq - xFundoDir)).toBeCloseTo(0.15, 6);
  });

  it('6: valores iniciais são constantes editáveis, rotulados como ponto de partida, sem cálculo de quantidade', () => {
    expect(ARMADURA_APOIO_LAJE_INICIAL).toEqual({ bitolaMm: 8, espacamentoCm: 15, esquerdaM: 0.5, direitaM: 0.5 });
    expect(ARMADURA_BALANCO_LAJE_INICIAL).toEqual({
      bitolaMm: 8,
      espacamentoCm: 15,
      dentroPainelM: 0.5,
      dobraPontaM: 0.05,
      distBitolaMm: 6.3,
      distEspacamentoCm: 20,
    });
    expect(validarArmadurasApoioLaje([{ bitolaMm: 10, espacamentoCm: 20, esquerdaM: 0.5, direitaM: 0.5 }])).toBeNull();
    expect(validarArmadurasApoioLaje([{ bitolaMm: 0, espacamentoCm: 20, esquerdaM: 0.5, direitaM: 0.5 }])).not.toBeNull();
    expect(validarArmaduraBalancoLaje(ARMADURA_BALANCO_LAJE_INICIAL)).toBeNull();
    expect(validarArmaduraBalancoLaje({ ...ARMADURA_BALANCO_LAJE_INICIAL, espacamentoCm: 0 })).not.toBeNull();
    // A laje dividida já nasce com o ponto de partida editável (sem quantidade calculada pelo app).
    const { store, esq } = casaInterna();
    expect(store.project.elements[esq.id] && isSlab(store.project.elements[esq.id])).toBe(true);
    const r = gerarArmaduraEstrutural(store.project, store.project.elements[esq.id] as Slab);
    const sup = barrasSup(r.barras, 8);
    expect(sup.length).toBeGreaterThan(0);
    expect(r.barras.every((b) => b.face !== 'superior' || b.bitolaMm === 8)).toBe(true);
  });
});
