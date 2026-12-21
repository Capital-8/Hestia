import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  gerarArmaduraEstrutural,
  makeColumn,
  type ArmaduraBarra,
  type ArmaduraDef,
  type ColumnType,
} from './index.ts';

/**
 * Cenário fixo (valores literais): Ø12,5 mm longitudinal, estribo Ø5,0 mm, cobrimento padrão 25 mm.
 * Contorno útil: hx = largura/2 − 0,03625; hy = profundidade/2 − 0,03625; rho = 0,00375 m.
 * Centro da barra de canto: bx = (hx − rho) + rho/√2; by = (hy − rho) + rho/√2.
 */
const D_LONG = 0.0125;
const COVER = 0.025;
const D_EST = 0.005;
const RAD = D_LONG / 2;

interface SecaoCaso {
  nome: string;
  width: number;
  depth: number;
  hx: number;
  hy: number;
  cx: number;
  cy: number;
  bx: number;
  by: number;
  /** Quantidade esperada por face de cada par: [por face vertical (x=±hx), por face horizontal (y=±hy)]. */
  pares: Record<number, [number, number]>;
}

const SECOES: SecaoCaso[] = [
  {
    nome: '20x40',
    width: 0.2,
    depth: 0.4,
    hx: 0.06375,
    hy: 0.16375,
    cx: 0.06,
    cy: 0.16,
    bx: 0.0626516500634292,
    by: 0.1626516500634292,
    pares: { 4: [0, 0], 6: [1, 0], 8: [2, 0], 10: [2, 1], 12: [3, 1] },
  },
  {
    nome: '30x30',
    width: 0.3,
    depth: 0.3,
    hx: 0.11375,
    hy: 0.11375,
    cx: 0.11,
    cy: 0.11,
    bx: 0.1126516500634292,
    by: 0.1126516500634292,
    pares: { 4: [0, 0], 6: [1, 0], 8: [1, 1], 10: [2, 1], 12: [2, 2] },
  },
  {
    nome: '30x60',
    width: 0.3,
    depth: 0.6,
    hx: 0.11375,
    hy: 0.26375,
    cx: 0.11,
    cy: 0.26,
    bx: 0.1126516500634292,
    by: 0.2626516500634292,
    pares: { 4: [0, 0], 6: [1, 0], 8: [2, 0], 10: [2, 1], 12: [3, 1] },
  },
  {
    nome: '25x25',
    width: 0.25,
    depth: 0.25,
    hx: 0.08875,
    hy: 0.08875,
    cx: 0.085,
    cy: 0.085,
    bx: 0.0876516500634292,
    by: 0.0876516500634292,
    pares: { 4: [0, 0], 6: [1, 0], 8: [1, 1], 10: [2, 1], 12: [2, 2] },
  },
];

const CRUZAR_Z = 1.5;

function pontoNaSecao(b: ArmaduraBarra): { x: number; y: number } {
  const pts = b.pontos;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const c = pts[i]!;
    const va = a[2] - CRUZAR_Z;
    const vc = c[2] - CRUZAR_Z;
    if (Math.abs(va) < 1e-9) return { x: a[0], y: a[1] };
    if (va * vc <= 0 && Math.abs(c[2] - a[2]) > 1e-12) {
      const t = (CRUZAR_Z - a[2]) / (c[2] - a[2]);
      return { x: a[0] + (c[0] - a[0]) * t, y: a[1] + (c[1] - a[1]) * t };
    }
  }
  throw new Error('Polilinha do longitudinal não cruza o plano z=1,5.');
}

function existePonto(pontos: readonly { x: number; y: number }[], x: number, y: number, tol = 1e-6): boolean {
  return pontos.some((p) => Math.hypot(p.x - x, p.y - y) <= tol);
}

function gerarPontos(secao: SecaoCaso, count: number): { pontos: { x: number; y: number }[]; avisos: string[] } {
  const p = createEmptyProject('Pilar cantos');
  const regras: ArmaduraDef[] = [
    { papel: 'longitudinal', bitolaMm: D_LONG * 1000, quantidade: count },
    { papel: 'estribo', bitolaMm: D_EST * 1000, espacamentoCm: 20 },
  ];
  const tipo: ColumnType = {
    ...p.columnTypes!['ct_conc_20x40']!,
    id: `ct_pilar_${secao.nome}`,
    name: `Pilar ${secao.nome}`,
    shape: 'rect',
    width: secao.width,
    depth: secao.depth,
    armadura: regras,
  };
  p.columnTypes![tipo.id] = tipo;
  const col = { ...makeColumn({ id: 'c_pilar', typeId: tipo.id, levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
  p.elements[col.id] = col;
  const r = gerarArmaduraEstrutural(p, col, tipo);
  const longs = r.barras.filter((b) => b.papel === 'longitudinal');
  return { pontos: longs.map(pontoNaSecao), avisos: r.avisos };
}

describe('armadura de pilar retangular: 4 cantos + barras proporcionais nas faces', () => {
  for (const secao of SECOES) {
    for (const count of [4, 6, 8, 10, 12]) {
      it(`${secao.nome} com ${count} barras: cantos, simetria, contorno e afastamento`, () => {
        const { pontos, avisos } = gerarPontos(secao, count);
        expect(avisos).toEqual([]);
        expect(pontos).toHaveLength(count);

        // (a) As 4 barras de canto existem nas diagonais internas dos cantos arredondados, simétricas.
        for (const sx of [-1, 1]) {
          for (const sy of [-1, 1]) {
            expect(existePonto(pontos, sx * secao.bx, sy * secao.by), `canto ${sx},${sy}`).toBe(true);
          }
        }

        // (b) Simetria de reflexão em x e em y.
        for (const q of pontos) {
          expect(existePonto(pontos, -q.x, q.y), `reflexo x de ${q.x},${q.y}`).toBe(true);
          expect(existePonto(pontos, q.x, -q.y), `reflexo y de ${q.x},${q.y}`).toBe(true);
        }

        // (c) Nenhuma barra fora do contorno útil dentro do estribo e distância mínima entre barras >= diâmetro.
        const limiteX = secao.width / 2 - COVER - D_EST - RAD;
        const limiteY = secao.depth / 2 - COVER - D_EST - RAD;
        expect(limiteX).toBeCloseTo(secao.hx, 12);
        expect(limiteY).toBeCloseTo(secao.hy, 12);
        for (const q of pontos) {
          expect(Math.abs(q.x)).toBeLessThanOrEqual(limiteX + 1e-9);
          expect(Math.abs(q.y)).toBeLessThanOrEqual(limiteY + 1e-9);
        }
        for (let i = 0; i < pontos.length; i++) {
          for (let j = i + 1; j < pontos.length; j++) {
            const d = Math.hypot(pontos[i]!.x - pontos[j]!.x, pontos[i]!.y - pontos[j]!.y);
            expect(d, `par ${i}-${j}`).toBeGreaterThanOrEqual(D_LONG - 1e-9);
          }
        }

        // (d) Distribuição proporcional por par de faces opostas (quantidade em cada face) e igual espaçamento.
        const [nV, nH] = secao.pares[count]!;
        const naVertical = pontos.filter((q) => Math.abs(Math.abs(q.x) - secao.hx) <= 1e-9);
        const naHorizontal = pontos.filter((q) => Math.abs(Math.abs(q.y) - secao.hy) <= 1e-9);
        expect(naVertical).toHaveLength(2 * nV);
        expect(naHorizontal).toHaveLength(2 * nH);
        const ysEsperados = Array.from({ length: nV }, (_, k) => -secao.cy + (2 * secao.cy * (k + 1)) / (nV + 1));
        const xsEsperados = Array.from({ length: nH }, (_, k) => -secao.cx + (2 * secao.cx * (k + 1)) / (nH + 1));
        for (const t of ysEsperados) {
          expect(existePonto(pontos, -secao.hx, t)).toBe(true);
          expect(existePonto(pontos, secao.hx, t)).toBe(true);
        }
        for (const t of xsEsperados) {
          expect(existePonto(pontos, t, -secao.hy)).toBe(true);
          expect(existePonto(pontos, t, secao.hy)).toBe(true);
        }
      });
    }
  }

  it('exemplos geométricos: 20x40 com 6 (meio das faces longas) e 30x30 com 8 (meio de cada face)', () => {
    const p20x40 = gerarPontos(SECOES[0]!, 6).pontos;
    const esperado20x40 = [
      { x: -0.0626516500634292, y: -0.1626516500634292 },
      { x: 0.0626516500634292, y: -0.1626516500634292 },
      { x: 0.0626516500634292, y: 0.1626516500634292 },
      { x: -0.0626516500634292, y: 0.1626516500634292 },
      { x: -0.06375, y: 0 },
      { x: 0.06375, y: 0 },
    ];
    for (const e of esperado20x40) expect(existePonto(p20x40, e.x, e.y)).toBe(true);

    const p30x30 = gerarPontos(SECOES[1]!, 8).pontos;
    const esperado30x30 = [
      { x: -0.1126516500634292, y: -0.1126516500634292 },
      { x: 0.1126516500634292, y: -0.1126516500634292 },
      { x: 0.1126516500634292, y: 0.1126516500634292 },
      { x: -0.1126516500634292, y: 0.1126516500634292 },
      { x: -0.11375, y: 0 },
      { x: 0.11375, y: 0 },
      { x: 0, y: -0.11375 },
      { x: 0, y: 0.11375 },
    ];
    for (const e of esperado30x30) expect(existePonto(p30x30, e.x, e.y)).toBe(true);
  });
});
