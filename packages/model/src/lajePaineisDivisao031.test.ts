import { describe, expect, it } from 'vitest';
import { boxOf, intersection, multiArea, type MultiPolygon, type Vec2 } from '@hestia/geom';
import { createEmptyProject, dividirLajePorVigas, makeBeam, type Beam, type PainelLajeCalculado, type Project } from './index.ts';

const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
const pts = (...c: Array<[number, number]>): Vec2[] => c.map(([x, y]) => ({ x, y }));

type V = [string, number, number, number, number, number?];

/** Vigas [id, x0, y0, x1, y1, largura]. */
function projeto(vigas: readonly V[]): Project {
  const p = createEmptyProject('Laje — divisão');
  const base = p.beamTypes!['bt_conc_20x50']!;
  let order = 1;
  for (const [id, x0, y0, x1, y1, largura = 0.2] of vigas) {
    const typeId = `bt_${Math.round(largura * 100)}`;
    p.beamTypes![typeId] = { ...base, id: typeId, width: largura };
    p.elements[id] = { ...makeBeam({ id, typeId, levelId: 'lv_0', a: { x: x0, y: y0 }, b: { x: x1, y: y1 } }), order: order++ } as Beam;
  }
  p.nextOrder = order;
  return p;
}

const dividir = (p: Project, boundary: Vec2[], holes: Vec2[][] = []) =>
  dividirLajePorVigas(p, { boundary, holes, typeId: 'ls_mac12', levelId: 'lv_0' }).paineis;

const multi = (x: PainelLajeCalculado): MultiPolygon => [[x.boundary, ...x.holes]];
const caixa = (x: PainelLajeCalculado): number[] => {
  const b = boxOf(x.boundary);
  return [b.minX, b.minY, b.maxX, b.maxY].map((v) => Math.round(v * 1000) / 1000);
};
const temCaixa = (paineis: PainelLajeCalculado[], esperada: number[]): boolean =>
  paineis.some((x) => caixa(x).every((v, i) => Math.abs(v - esperada[i]!) < 1e-6));

/** Sem sobreposição, área total dada, coordenadas limpas e nenhum painel mais estreito que a viga. */
function conferir(paineis: PainelLajeCalculado[], area: number, larguraViga = 0.2): void {
  expect(paineis.reduce((s, x) => s + x.area, 0)).toBeCloseTo(area, 5);
  for (let i = 0; i < paineis.length; i++) {
    const b = boxOf(paineis[i]!.boundary);
    expect(Math.min(b.maxX - b.minX, b.maxY - b.minY)).toBeGreaterThan(larguraViga);
    for (const q of paineis[i]!.boundary) {
      expect(Math.abs(q.x * 1e6 - Math.round(q.x * 1e6))).toBeLessThan(1e-3);
      expect(Math.abs(q.y * 1e6 - Math.round(q.y * 1e6))).toBeLessThan(1e-3);
    }
    for (let j = i + 1; j < paineis.length; j++) expect(multiArea(intersection(multi(paineis[i]!), multi(paineis[j]!)))).toBeLessThan(1e-6);
  }
}

describe('divisão pelas vigas: casos gerais', () => {
  it('malha ortogonal com furo encostado numa viga: um painel por vão e a divisa continua no eixo', () => {
    const p = projeto([
      ['o', 0, 0, 0, 8], ['m', 4, 0, 4, 8], ['l', 8, 0, 8, 8],
      ['s', 0, 0, 8, 0], ['c', 0, 4, 8, 4], ['n', 0, 8, 8, 8],
    ]);
    // O furo começa dentro da largura da viga x = 4 e termina no eixo y = 4.
    const furo = rect(4.075, 1, 5.5, 4);
    const r = dividir(p, rect(-0.1, -0.1, 8.1, 8.1), [furo]);
    expect(r).toHaveLength(4);
    conferir(r, 8.2 * 8.2 - 1.425 * 3);
    for (const c of [[-0.1, -0.1, 4, 4], [4, -0.1, 8.1, 4], [-0.1, 4, 4, 8.1], [4, 4, 8.1, 8.1]]) expect(temCaixa(r, c)).toBe(true);
    for (const x of r) expect(x.apoiosBorda.some((a) => a.tipo === 'livre' && a.vigaId !== undefined)).toBe(false);
  });

  it('borda da laje passando meia viga (ou parando antes do eixo vizinho) não deixa faixa solta', () => {
    const p = projeto([['o', 0, 0, 0, 4], ['m', 4, 0, 4, 4], ['s', 0, 0, 8, 0], ['c', 0, 4, 8, 4, 0.3], ['l', 8, 0, 8, 4]]);
    // O topo passa 10 cm do eixo da viga de 30 cm: dentro da largura dela.
    const r = dividir(p, rect(-0.1, -0.1, 8.1, 4.1));
    expect(r).toHaveLength(2);
    conferir(r, 8.2 * 4.25, 0.3);
  });

  it('com laje vizinha do outro lado da viga, a sobra dentro da largura fica no painel deste lado', () => {
    const p = projeto([['o', 0, 0, 0, 4], ['m', 4, 0, 4, 4], ['l', 8, 0, 8, 4], ['s', 0, 0, 8, 0], ['c', 0, 4, 8, 4, 0.3]]);
    p.elements['vizinha'] = {
      id: 'vizinha', kind: 'slab', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(-0.1, 4.1, 8.1, 7), holes: [], heightOffset: 0, order: 99,
    } as never;
    const r = dividir(p, rect(-0.1, -0.1, 8.1, 4.1));
    expect(r).toHaveLength(2);
    conferir(r, 8.2 * 4.2);
    expect(temCaixa(r, [-0.1, -0.1, 4, 4.1])).toBe(true);
    // A borda dentro da largura da viga continua apoiada.
    for (const x of r) expect(x.apoiosBorda.every((a) => a.tipo !== 'livre')).toBe(true);
  });

  it('viga que termina em outra (ou quase) divide só o lado dela, sem sair do próprio eixo', () => {
    const p = projeto([
      ['o', 0, 0, 0, 6], ['l', 8, 0, 8, 6], ['s', 0, 0, 8, 0], ['n', 0, 6, 8, 6], ['c', 0, 3, 8, 3],
      // Para na face da viga do meio, 10 cm antes do eixo.
      ['t', 5, 3.1, 5, 6],
    ]);
    const r = dividir(p, rect(-0.1, -0.1, 8.1, 6.1));
    expect(r).toHaveLength(3);
    conferir(r, 8.2 * 6.2);
    for (const c of [[-0.1, -0.1, 8.1, 3], [-0.1, 3, 5, 6.1], [5, 3, 8.1, 6.1]]) expect(temCaixa(r, c)).toBe(true);
    for (const x of r) expect(x.boundary).toHaveLength(4);
  });

  it('ponta de viga que sobra no vão não divide nada, mas o resto dela continua dividindo', () => {
    const p = projeto([['o', 0, 0, 0, 4], ['m', 4, 0, 4, 4], ['l', 8, 0, 8, 4], ['s', 2, 0, 8, 0]]);
    const r = dividir(p, rect(0, -1, 8, 4));
    // A viga "s" começa no meio do vão: a ponta solta some e ela só separa o vão da direita.
    expect(temCaixa(r, [4, 0, 8.1, 4])).toBe(true);
    expect(r.reduce((s, x) => s + x.area, 0)).toBeGreaterThanOrEqual(8 * 5 - 1e-6);
  });

  it('beiral em volta é painel próprio, separado dos cômodos', () => {
    const p = projeto([['o', 0, 0, 0, 4], ['m', 4, 0, 4, 4], ['l', 8, 0, 8, 4], ['s', 0, 0, 8, 0], ['n', 0, 4, 8, 4]]);
    const r = dividir(p, rect(-1, -1, 9, 5));
    expect(r).toHaveLength(3);
    conferir(r, 60);
    const beiral = r.find((x) => x.holes.length === 1)!;
    expect(beiral.balanco).toBe(true);
    expect(beiral.area).toBeCloseTo(60 - 32, 6);
  });

  it('vão sem viga num dos lados: a continuação da viga separa o cômodo do beiral', () => {
    const p = projeto([['o', 0, 0, 0, 4], ['m', 4, 0, 4, 4], ['l', 8, -2, 8, 4], ['s', 0, 0, 4, 0], ['n', 0, 4, 8, 4]]);
    const r = dividir(p, rect(-1, -2.1, 9, 5));
    expect(temCaixa(r, [4, 0, 8, 4])).toBe(true);
    conferir(r, 10 * 7.1);
  });

  it('malha inclinada de verdade: quatro vãos iguais, divisas nos eixos', () => {
    const a = Math.PI / 9;
    const g = (x: number, y: number): [number, number] => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
    const v = (id: string, p0: [number, number], p1: [number, number]): V => [id, ...p0, ...p1];
    const p = projeto([
      v('o', g(0, 0), g(0, 8)), v('m', g(4, 0), g(4, 8)), v('l', g(8, 0), g(8, 8)),
      v('s', g(0, 0), g(8, 0)), v('c', g(0, 4), g(8, 4)), v('n', g(0, 8), g(8, 8)),
    ]);
    const r = dividir(p, [g(-0.1, -0.1), g(8.1, -0.1), g(8.1, 8.1), g(-0.1, 8.1)].map(([x, y]) => ({ x, y })));
    expect(r).toHaveLength(4);
    expect(r.reduce((s, x) => s + x.area, 0)).toBeCloseTo(8.2 * 8.2, 4);
    for (const x of r) {
      expect(x.boundary).toHaveLength(4);
      expect(x.area).toBeCloseTo(4.1 * 4.1, 4);
    }
  });

  it('pavimento com balanço, escada e borda além da viga: os painéis da casa de exemplo', () => {
    const vigas: V[] = [
      ['S01', 1.5, 6.2, 10.7, 6.2, 0.3], ['S02', 10.7, 6.2, 18.5, 6.2], ['S03', 18.5, 5, 18.5, 16.4], ['S04', 14.3, 5, 14.3, 12.2],
      ['S05', 12.1, 5, 18.5, 5], ['S06', 1.5, 12.2, 10.7, 12.2], ['S07', 10.7, 12.2, 18.5, 12.2], ['S08', 1.5, 6.2, 1.5, 22],
      ['S09', 10.7, 6.2, 10.7, 16.4], ['S10', 10.7, 16.4, 10.7, 22], ['S11', 1.5, 16.4, 10.7, 16.4], ['S12', 4.7, 12.2, 4.7, 22, 0.15],
      ['S13', 1.5, 22, 10.7, 22, 0.3], ['S18', 10.7, 16.4, 18.5, 16.4], ['S19', 6.1, 6.2, 6.1, 12.2, 0.15],
    ];
    const p = projeto(vigas);
    const laje = pts([1.4, 4.9], [18.6, 4.9], [18.6, 16.4], [10.8, 16.4], [10.8, 22.1], [1.4, 22.1]);
    // A sacada é outra laje: a fachada norte tem laje dos dois lados.
    p.elements['sacada'] = {
      id: 'sacada', kind: 'slab', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(1.4, 22.1, 10.8, 26), holes: [], heightOffset: 0, order: 99,
    } as never;
    const r = dividir(p, laje, [rect(10.775, 7, 12, 12.2)]);
    const esperadas = [
      [1.4, 16.4, 4.7, 22.1], [4.7, 16.4, 10.8, 22.1], [1.4, 12.2, 4.7, 16.4], [4.7, 12.2, 10.7, 16.4], [10.7, 12.2, 18.6, 16.5],
      [1.4, 6.2, 6.1, 12.2], [6.1, 6.2, 10.7, 12.2], [10.7, 6.2, 14.3, 12.2], [14.3, 6.2, 18.6, 12.2], [1.4, 4.9, 14.3, 6.2], [14.3, 4.9, 18.6, 6.2],
    ];
    expect(r.map(caixa)).toHaveLength(esperadas.length);
    for (const c of esperadas) expect(temCaixa(r, c), `painel ${c.join(' ')}`).toBe(true);
    conferir(r, r.reduce((s, x) => s + x.area, 0));
    // Fora o trecho da borda leste levado à face de fora da S18, a área é a da laje original.
    expect(r.reduce((s, x) => s + x.area, 0)).toBeCloseTo(multiArea([[laje, rect(10.775, 7, 12, 12.2)]]) + 7.8 * 0.1, 5);
    for (const x of r) for (const q of x.boundary) if (q.y > 16.35 && q.y < 16.45) expect(q.y).toBe(16.4);
  });
});
