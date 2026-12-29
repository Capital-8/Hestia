import { describe, expect, it } from 'vitest';
import { corpoEstofadoInflado, dimensoesEstofado, inflarEstofado, type OpcoesEstofadoInflar } from './estofadoInflar.ts';
import { mapaDeArestas, numeroDeVertices, subdividir, triangulosDaMalha, VINCO_VIVO, type MalhaControle } from './malhaEditavel.ts';

const BASE: OpcoesEstofadoInflar = {
  contorno: 'retangulo',
  larguraM: 0.6,
  profundidadeM: 0.4,
  espessuraBordaM: 0.12,
  pressaoM: 0.06,
  vincoBorda: 0.5,
  divisoes: 8,
  raioCantoM: 0.04,
};

function euler(m: MalhaControle): number {
  return numeroDeVertices(m) - mapaDeArestas(m).size + m.faces.length;
}

function volume(m: MalhaControle, esc: [number, number, number]): number {
  const t = triangulosDaMalha(m, esc);
  let v = 0;
  for (let i = 0; i < t.indices.length; i += 3) {
    const a = t.indices[i]! * 3;
    const b = t.indices[i + 1]! * 3;
    const c = t.indices[i + 2]! * 3;
    const p = t.positions;
    v += (p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) - p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!) + p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!)) / 6;
  }
  return v;
}

function limites(m: MalhaControle, esc: [number, number, number]): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.vertices.length; i += 3) {
    for (let e = 0; e < 3; e++) {
      const v = m.vertices[i + e]! * esc[e]!;
      if (v < min[e]!) min[e] = v;
      if (v > max[e]!) max[e] = v;
    }
  }
  return { min, max };
}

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

const OPCOES_BASE: OpcoesEstofadoInflar[] = [
  { ...BASE, contorno: 'retangulo' },
  { ...BASE, contorno: 'circulo', larguraM: 0.6, profundidadeM: 0.6, raioCantoM: undefined },
];

describe('estofado inflado: malha editável válida', () => {
  it('é fechada, manifold e de gênero 0 (Euler = 2), com normais para fora e volume positivo', () => {
    for (const o of OPCOES_BASE) {
      const m = inflarEstofado(o);
      const dims = dimensoesEstofado(o);
      expect(euler(m)).toBe(2);
      expect(fechadaComDuasFacesPorAresta(m)).toBe(true);
      expect(volume(m, dims)).toBeGreaterThan(0);
      // 2N² faces de topo/base + 4N faces laterais; 2(N+1)² vértices.
      expect(m.faces).toHaveLength(2 * 8 * 8 + 4 * 8);
      expect(numeroDeVertices(m)).toBe(2 * 9 * 9);
      // faces de cima voltadas para +Z e as de baixo para -Z; laterais apontam para fora do centro
      const esc = dims;
      for (let i = 0; i < m.faces.length; i++) {
        const f = m.faces[i]!;
        const p = (v: number): [number, number, number] => [m.vertices[v * 3]! * esc[0], m.vertices[v * 3 + 1]! * esc[1], m.vertices[v * 3 + 2]! * esc[2]];
        const a = p(f[0]!), b = p(f[1]!), c = p(f[2]!);
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
        const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
        const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
        const zs = f.map((v) => m.vertices[v * 3 + 2]! * esc[2]);
        if (i < 2 * 8 * 8) {
          const faceDoTopo = i % 2 === 0;
          expect(faceDoTopo ? n[2]! > 0 : n[2]! < 0).toBe(true);
        } else {
          const cx = f.reduce((s, v) => s + m.vertices[v * 3]! * esc[0], 0) / f.length - esc[0] / 2;
          const cy = f.reduce((s, v) => s + m.vertices[v * 3 + 1]! * esc[1], 0) / f.length - esc[1] / 2;
          expect(cx * n[0]! + cy * n[1]!).toBeGreaterThan(0);
          expect(Math.max(...zs)).toBeGreaterThan(0.1);
        }
      }
    }
  });

  it('as medidas externas batem com as pedidas dentro de 1 mm', () => {
    for (const o of OPCOES_BASE) {
      const m = inflarEstofado(o);
      const dims = dimensoesEstofado(o);
      const { min, max } = limites(m, dims);
      expect(max[0] - min[0]).toBeCloseTo(o.larguraM, 3);
      expect(max[1] - min[1]).toBeCloseTo(o.profundidadeM, 3);
      expect(max[2] - min[2]).toBeCloseTo(o.espessuraBordaM + o.pressaoM + (o.pressaoBaseM ?? 0), 3);
      expect(Math.abs(max[0] - min[0] - o.larguraM)).toBeLessThan(0.001);
      expect(Math.abs(max[1] - min[1] - o.profundidadeM)).toBeLessThan(0.001);
      expect(Math.abs(max[2] - min[2] - (o.espessuraBordaM + o.pressaoM + (o.pressaoBaseM ?? 0)))).toBeLessThan(0.001);
    }
  });

  it('é simétrica nos dois planos centrais e determinística', () => {
    for (const o of OPCOES_BASE) {
      const a = inflarEstofado(o);
      const b = inflarEstofado(o);
      expect(a).toEqual(b);
      const chaves = new Map<string, number>();
      const q = (v: number): number => Math.round(v * 1e7) / 1e7;
      for (let i = 0; i < a.vertices.length; i += 3) {
        chaves.set(`${q(a.vertices[i]!)},${q(a.vertices[i + 1]!)},${q(a.vertices[i + 2]!)}`, i / 3);
      }
      for (let i = 0; i < a.vertices.length; i += 3) {
        const x = a.vertices[i]!, y = a.vertices[i + 1]!, z = a.vertices[i + 2]!;
        expect(chaves.has(`${q(1 - x)},${q(y)},${q(z)}`)).toBe(true);
        expect(chaves.has(`${q(x)},${q(1 - y)},${q(z)}`)).toBe(true);
        expect(chaves.has(`${q(1 - x)},${q(1 - y)},${q(z)}`)).toBe(true);
      }
    }
  });

  it('os ids de vértice e de face são estáveis: mudar a pressão mantém a mesma topologia', () => {
    const a = inflarEstofado({ ...BASE, pressaoM: 0, pressaoBaseM: 0 });
    const b = inflarEstofado({ ...BASE, pressaoM: 0.05, pressaoBaseM: 0.03 });
    expect(b.faces).toEqual(a.faces);
    expect(numeroDeVertices(b)).toBe(numeroDeVertices(a));
  });

  it('pressão 0 e base reta dão uma caixa plana com o volume pedido', () => {
    const o: OpcoesEstofadoInflar = { ...BASE, contorno: 'retangulo', raioCantoM: 0, pressaoM: 0, pressaoBaseM: 0, vincoBorda: 0 };
    const m = inflarEstofado(o);
    const dims = dimensoesEstofado(o);
    expect(dims).toEqual([0.6, 0.4, 0.12]);
    for (let i = 0; i < m.vertices.length; i += 3) {
      const z = m.vertices[i + 2]!;
      expect(z === 0 || z === 1).toBe(true);
    }
    const esperado = 0.6 * 0.4 * 0.12;
    expect(volume(m, dims)).toBeCloseTo(esperado, 9);
    expect(m.vincos).toBeUndefined();
  });

  it('topo e base inflam de forma independente', () => {
    const soTopo: OpcoesEstofadoInflar = { ...BASE, pressaoM: 0.08, pressaoBaseM: 0 };
    const comBase: OpcoesEstofadoInflar = { ...BASE, pressaoM: 0.08, pressaoBaseM: 0.05 };
    const a = inflarEstofado(soTopo);
    const b = inflarEstofado(comBase);
    const dimsA = dimensoesEstofado(soTopo);
    const dimsB = dimensoesEstofado(comBase);
    expect(dimsA[2]).toBeCloseTo(0.12 + 0.08, 9);
    expect(dimsB[2]).toBeCloseTo(0.12 + 0.08 + 0.05, 9);
    const centroTopo = (n: number): number => (n / 2) * (n + 1) + n / 2;
    const iA = centroTopo(8);
    const base = 9 * 9;
    // base reta: fundo todo em z = 0; com pressão na base o centro desce e a borda sobe para a espessura da borda.
    expect(a.vertices[iA * 3 + 2]).toBe(1);
    expect(a.vertices[(base + iA) * 3 + 2]).toBe(0);
    expect(b.vertices[iA * 3 + 2]).toBe(1);
    expect(b.vertices[(base + iA) * 3 + 2]).toBe(0);
    // o contorno da base fica na cota da pressão da base, mantendo a faixa lateral com a espessura pedida
    const cantoBase = (base + 0) * 3 + 2;
    expect(b.vertices[cantoBase]! * dimsB[2]).toBeCloseTo(0.05, 9);
    expect((b.vertices[(iA) * 3 + 2]! - b.vertices[(base + 0) * 3 + 2]!) * dimsB[2]).toBeCloseTo(0.12 + 0.08, 9);
  });

  it('vinco na borda marca a linha de costura e sobrevive à subdivisão', () => {
    const sem = inflarEstofado({ ...BASE, vincoBorda: 0 });
    expect(sem.vincos).toBeUndefined();
    const com = inflarEstofado({ ...BASE, vincoBorda: 1, divisoes: 8 });
    const chaves = Object.keys(com.vincos ?? {});
    expect(chaves).toHaveLength(2 * 4 * 8);
    expect(new Set(Object.values(com.vincos!))).toEqual(new Set([VINCO_VIVO]));
    const arestas = mapaDeArestas(com);
    for (const k of chaves) {
      expect(arestas.get(k)?.faces).toHaveLength(2);
      const [x, y] = k.split('-').map(Number) as [number, number];
      const base = 9 * 9;
      expect((x < base && y < base) || (x >= base && y >= base)).toBe(true);
    }
    const sub = subdividir(com, 1);
    expect(Object.keys(sub.vincos ?? {}).length).toBeGreaterThan(0);
    expect(Object.values(sub.vincos!).every((v) => v === VINCO_VIVO - 1)).toBe(true);
  });

  it('o corpo criado é uma malha editável comum, com papel estofado e medidas em mm', () => {
    const corpo = corpoEstofadoInflado('est1', 'Almofada', BASE, { material: 'comp_tecido_linho' });
    expect(corpo.papel).toBe('estofado');
    expect(corpo.material).toBe('comp_tecido_linho');
    expect(corpo.estofado).toBeUndefined();
    expect(corpo.forma.tipo).toBe('malhaEditavel');
    if (corpo.forma.tipo === 'malhaEditavel') {
      expect(corpo.forma.largura).toBe('600');
      expect(corpo.forma.profundidade).toBe('400');
      expect(corpo.forma.altura).toBe('180');
      expect(corpo.forma.vincos).toBeDefined();
    }
  });
});
