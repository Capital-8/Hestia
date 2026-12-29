import { describe, expect, it } from 'vitest';
import { corpoEstofadoInflado } from './estofadoInflar.ts';
import {
  COLCHA_MARGEM_M,
  dimensoesColchaSimulada,
  dimensoesTravesseiroSimulado,
  simularColcha,
  simularTravesseiro,
  type OpcoesColchaSimulada,
  type OpcoesTravesseiroSimulado,
} from './estofadoSimulacao.ts';
import { mapaDeArestas, numeroDeVertices, problemaDaMalha, triangulosDaMalha, type MalhaControle } from './malhaEditavel.ts';

const TRAVESSEIRO: OpcoesTravesseiroSimulado = {
  larguraM: 0.65,
  profundidadeM: 0.4,
  alturaM: 0.13,
  espessuraBordaM: 0.04,
  pressaoM: 0.09,
  vincos: 2,
  semente: 3,
  limiteTriangulos: 2000,
};

const COLCHA: OpcoesColchaSimulada = {
  larguraM: 1.38,
  profundidadeM: 1.88,
  alturaColchaoM: 0.25,
  quedaM: 0.3,
  dobraCabeca: false,
  semente: 0,
  limiteTriangulos: 4000,
};

function fechadaComDuasFacesPorAresta(m: MalhaControle): boolean {
  const arestas = mapaDeArestas(m);
  if ([...arestas.values()].some((a) => a.faces.length !== 2)) return false;
  const dirigidas = new Map<string, number>();
  for (const f of m.faces) {
    for (let i = 0; i < f.length; i++) {
      const a = f[i]!;
      const b = f[(i + 1) % f.length]!;
      const k = `${a}>${b}`;
      dirigidas.set(k, (dirigidas.get(k) ?? 0) + 1);
    }
  }
  return [...dirigidas.values()].every((n) => n === 1) && [...dirigidas.keys()].every((k) => {
    const [a, b] = k.split('>').map(Number) as [number, number];
    return dirigidas.get(`${b}>${a}`) === 1;
  });
}

function volume(m: MalhaControle, dims: [number, number, number]): number {
  const t = triangulosDaMalha(m, dims);
  const p = t.positions;
  let v = 0;
  for (let i = 0; i < t.indices.length; i += 3) {
    const a = t.indices[i]! * 3;
    const b = t.indices[i + 1]! * 3;
    const c = t.indices[i + 2]! * 3;
    v += (
      p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!)
      - p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!)
      + p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!)
    ) / 6;
  }
  return v;
}

function semNan(m: MalhaControle): boolean {
  return m.vertices.every((v) => Number.isFinite(v))
    && m.faces.every((f) => f.every((v) => Number.isInteger(v) && v >= 0 && v < numeroDeVertices(m)));
}

describe('travesseiro e colcha por simulação simples (congelados em malha)', () => {
  it('gera malha fechada, válida, sem NaN e com volume positivo nos dois tipos e presets', () => {
    const malhas: Array<[MalhaControle, [number, number, number]]> = [
      [simularTravesseiro(TRAVESSEIRO), dimensoesTravesseiroSimulado(TRAVESSEIRO)],
      [simularTravesseiro({ ...TRAVESSEIRO, semente: 9, vincos: 1 }), dimensoesTravesseiroSimulado(TRAVESSEIRO)],
      [simularColcha(COLCHA), dimensoesColchaSimulada(COLCHA)],
      [simularColcha({ ...COLCHA, dobraCabeca: true, semente: 5 }), dimensoesColchaSimulada({ ...COLCHA, dobraCabeca: true, semente: 5 })],
    ];
    for (const [m, dims] of malhas) {
      expect(semNan(m)).toBe(true);
      expect(problemaDaMalha(m)).toBeNull();
      expect(fechadaComDuasFacesPorAresta(m)).toBe(true);
      expect(volume(m, dims)).toBeGreaterThan(0);
    }
  });

  it('é determinística para a mesma semente e muda as dobras com outra semente', () => {
    expect(simularTravesseiro(TRAVESSEIRO)).toEqual(simularTravesseiro(TRAVESSEIRO));
    expect(simularColcha(COLCHA)).toEqual(simularColcha(COLCHA));
    expect(simularTravesseiro({ ...TRAVESSEIRO, semente: 4 }).vertices).not.toEqual(simularTravesseiro(TRAVESSEIRO).vertices);
    expect(simularColcha({ ...COLCHA, semente: 4 }).vertices).not.toEqual(simularColcha(COLCHA).vertices);
    expect(simularColcha({ ...COLCHA, semente: 4 })).toEqual(simularColcha({ ...COLCHA, semente: 4 }));
  });

  it('a colcha não atravessa o colchão: sobre a planta fica acima do topo', () => {
    for (const dobraCabeca of [false, true]) {
      const o = { ...COLCHA, dobraCabeca, quedaM: 0.32 };
      const m = simularColcha(o);
      const dims = dimensoesColchaSimulada(o);
      for (let i = 0; i < m.vertices.length; i += 3) {
        const x = m.vertices[i]! * dims[0] - COLCHA_MARGEM_M;
        const y = m.vertices[i + 1]! * dims[1] - COLCHA_MARGEM_M;
        const z = m.vertices[i + 2]! * dims[2];
        if (x > 0 && x < o.larguraM && y > 0 && y < o.profundidadeM) {
          expect(z).toBeGreaterThanOrEqual(o.alturaColchaoM - 1e-6);
        }
      }
    }
  });

  it('a queda da colcha é configurável: mais queda desce mais na lateral', () => {
    const base = { ...COLCHA, alturaColchaoM: 0.6 };
    const curta = simularColcha({ ...base, quedaM: 0.12 });
    const longa = simularColcha({ ...base, quedaM: 0.34 });
    const zMin = (m: MalhaControle): number => {
      let z = Infinity;
      for (let i = 2; i < m.vertices.length; i += 3) z = Math.min(z, m.vertices[i]!);
      return z;
    };
    expect(zMin(longa)).toBeLessThan(zMin(curta) - 0.1);
    expect(dimensoesColchaSimulada({ ...base, quedaM: 0.12 })).toEqual(dimensoesColchaSimulada({ ...base, quedaM: 0.34 }));
  });

  it('o travesseiro fica apoiado: nenhum vértice abaixo do plano de apoio', () => {
    for (const apoio of ['plano', 'caixa'] as const) {
      const o = { ...TRAVESSEIRO, apoio, ...(apoio === 'caixa' ? { apoioCaixaM: { larguraM: 0.65, profundidadeM: 0.4 } } : {}) };
      const m = simularTravesseiro(o);
      for (let i = 2; i < m.vertices.length; i += 3) expect(m.vertices[i]!).toBeGreaterThanOrEqual(0);
      const zs = Array.from({ length: m.vertices.length / 3 }, (_, i) => m.vertices[i * 3 + 2]!);
      expect(Math.min(...zs)).toBeLessThan(0.05);
      expect(Math.max(...zs)).toBeCloseTo(1, 6);
    }
  });

  it('respeita o limite de triângulos pedido', () => {
    for (const limite of [200, 600]) {
      for (const m of [
        simularTravesseiro({ ...TRAVESSEIRO, limiteTriangulos: limite }),
        simularColcha({ ...COLCHA, limiteTriangulos: limite }),
      ]) {
        const tri = m.faces.reduce((soma, f) => soma + (f.length - 2), 0);
        expect(tri).toBeLessThanOrEqual(limite);
        expect(problemaDaMalha(m)).toBeNull();
        expect(fechadaComDuasFacesPorAresta(m)).toBe(true);
      }
    }
  });

  it('gera cada peça em menos de 400 ms', () => {
    const medir = (f: () => MalhaControle): number => {
      const t0 = performance.now();
      const m = f();
      const dt = performance.now() - t0;
      expect(m.faces.length).toBeGreaterThan(0);
      return dt;
    };
    medir(() => simularTravesseiro(TRAVESSEIRO));
    medir(() => simularColcha(COLCHA));
    const tTrav = medir(() => simularTravesseiro(TRAVESSEIRO));
    const tColcha = medir(() => simularColcha(COLCHA));
    expect(tTrav).toBeLessThan(400);
    expect(tColcha).toBeLessThan(400);
  });

  it('o corpo criado pelo painel é malha editável comum, com o material da biblioteca', () => {
    const trav = corpoEstofadoInflado('t1', 'Travesseiro macio', { ...TRAVESSEIRO, contorno: 'retangulo', larguraM: 0.65, profundidadeM: 0.4, alturaM: 0.13, espessuraBordaM: 0.04, pressaoM: 0.09, vincoBorda: 0.4, divisoes: 12, simulacao: 'travesseiro' }, { material: 'comp_tecido_algodao' });
    expect(trav.forma.tipo).toBe('malhaEditavel');
    expect(trav.papel).toBe('estofado');
    expect(trav.material).toBe('comp_tecido_algodao');
    expect(trav.estofado).toBeUndefined();
    if (trav.forma.tipo === 'malhaEditavel') {
      expect(trav.forma.largura).toBe('650');
      expect(trav.forma.profundidade).toBe('400');
      expect(trav.forma.altura).toBe('130');
      expect(problemaDaMalha({ vertices: trav.forma.vertices, faces: trav.forma.faces })).toBeNull();
    }
    const col = corpoEstofadoInflado('c1', 'Colcha', { ...COLCHA, contorno: 'retangulo', larguraM: 1.38, profundidadeM: 1.88, alturaM: 0.25, espessuraBordaM: 0.25, pressaoM: 0, vincoBorda: 0, divisoes: 12, simulacao: 'colcha' }, {});
    expect(col.forma.tipo).toBe('malhaEditavel');
    if (col.forma.tipo === 'malhaEditavel') {
      // 1,38 m + 2 × 20 mm de margem; 0,25 m + 6 mm acima do colchão.
      expect(col.forma.largura).toBe('1420');
      expect(col.forma.profundidade).toBe('1920');
      expect(col.forma.altura).toBe('256');
    }
  });
});
