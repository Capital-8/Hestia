import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { carregarCorposCorteWasm } from '@hestia/geom';
import { subtrairMalha, volumeDaMalha } from './corposCsg.ts';
import type { Malha } from './malha.ts';

/* Contrato da subtração A − B: fronteira fechada, orientada, sem lixo, igual em TypeScript e Rust. */

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vert = (m: Malha, i: number): V3 => [m.positions[i * 3]!, m.positions[i * 3 + 1]!, m.positions[i * 3 + 2]!];
const tri = (m: Malha, t: number): [V3, V3, V3] => [vert(m, m.indices[t * 3]!), vert(m, m.indices[t * 3 + 1]!), vert(m, m.indices[t * 3 + 2]!)];
const nTri = (m: Malha): number => m.indices.length / 3;
const vazia = (): Malha => ({ positions: [], normals: [], indices: [], pecaDoTriangulo: [] });

/** Prisma de base convexa anti-horária entre `z0` e `z1`, um vértice por canto de face. */
function prisma(base: [number, number][], z0: number, z1: number, mover: (p: V3) => V3 = (p) => p): Malha {
  const m = vazia();
  const face = (...q: V3[]): void => {
    const p = q.map(mover);
    const n = cross(sub(p[1]!, p[0]!), sub(p[2]!, p[0]!));
    const l = Math.hypot(...n);
    const i0 = m.positions.length / 3;
    for (const v of p) { m.positions.push(...v); m.normals.push(n[0] / l, n[1] / l, n[2] / l); }
    for (let i = 1; i + 1 < p.length; i++) { m.indices.push(i0, i0 + i, i0 + i + 1); m.pecaDoTriangulo.push(0); }
  };
  base.forEach((a, i) => {
    const b = base[(i + 1) % base.length]!;
    face([a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]);
  });
  face(...base.map((p): V3 => [p[0], p[1], z1]));
  face(...[...base].reverse().map((p): V3 => [p[0], p[1], z0]));
  return m;
}
const caixa = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mover?: (p: V3) => V3): Malha =>
  prisma([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], z0, z1, mover);
const poligono = (cx: number, cy: number, r: number, n: number): [number, number][] =>
  Array.from({ length: n }, (_, i): [number, number] => [cx + r * Math.cos((2 * Math.PI * i) / n), cy + r * Math.sin((2 * Math.PI * i) / n)]);
const areaPoligono = (r: number, n: number): number => (n * r * r * Math.sin((2 * Math.PI) / n)) / 2;

/** Saldo de arestas (pontos unidos a 1e-6 m): 0 quando toda aresta tem a sua oposta. */
function abertas(m: Malha): number {
  const ids = new Map<string, number>();
  const pontos: V3[] = [];
  const id = (p: V3): number => {
    const nome = p.join();
    let v = ids.get(nome);
    if (v === undefined) {
      v = pontos.findIndex((q) => Math.hypot(...sub(p, q)) <= 1e-6);
      if (v < 0) { v = pontos.length; pontos.push(p); }
      ids.set(nome, v);
    }
    return v;
  };
  const saldo = new Map<string, number>();
  for (let t = 0; t < nTri(m); t++) {
    const v = tri(m, t).map(id);
    for (let k = 0; k < 3; k++) {
      const a = v[k]!, b = v[(k + 1) % 3]!;
      if (a === b) continue;
      const nome = a < b ? `${a},${b}` : `${b},${a}`;
      saldo.set(nome, (saldo.get(nome) ?? 0) + (a < b ? 1 : -1));
    }
  }
  return [...saldo.values()].reduce((s, v) => s + Math.abs(v), 0);
}

const area = (m: Malha): number => Array.from({ length: nTri(m) }, (_, t) => {
  const [a, b, c] = tri(m, t);
  return Math.hypot(...cross(sub(b, a), sub(c, a))) / 2;
}).reduce((s, v) => s + v, 0);

/** Fecho, vértices próprios, sem degenerados, normais unitárias e do lado de fora. */
function conferir(m: Malha): void {
  expect(abertas(m)).toBe(0);
  expect(m.positions.length).toBe(m.indices.length * 3);
  expect(m.normals.length).toBe(m.positions.length);
  expect(m.pecaDoTriangulo).toEqual(new Array(nTri(m)).fill(0));
  expect(new Set(m.indices).size).toBe(m.indices.length);
  for (let t = 0; t < nTri(m); t++) {
    const [a, b, c] = tri(m, t);
    const g = cross(sub(b, a), sub(c, a));
    expect(Math.hypot(...g)).toBeGreaterThan(0);
    for (let k = 0; k < 3; k++) {
      const i = m.indices[t * 3 + k]! * 3;
      const n: V3 = [m.normals[i]!, m.normals[i + 1]!, m.normals[i + 2]!];
      expect(Math.abs(Math.hypot(...n) - 1)).toBeLessThan(1e-9);
      expect(dot(n, g)).toBeGreaterThan(0);
    }
  }
}

function dentro(m: Malha, p: V3): boolean {
  let soma = 0;
  for (let t = 0; t < nTri(m); t++) {
    const [a, b, c] = tri(m, t).map((v) => sub(v, p)) as [V3, V3, V3];
    const la = Math.hypot(...a), lb = Math.hypot(...b), lc = Math.hypot(...c);
    soma += Math.atan2(dot(a, cross(b, c)), la * lb * lc + dot(a, b) * lc + dot(b, c) * la + dot(c, a) * lb);
  }
  return Math.abs(soma / (2 * Math.PI)) > 0.5;
}

function aleatorio(semente: number): () => number {
  let s = semente >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function girar(ax: number, ay: number, az: number, t: V3 = [0, 0, 0]): (p: V3) => V3 {
  return ([x0, y0, z0]) => {
    const y1 = y0 * Math.cos(ax) - z0 * Math.sin(ax), z1 = y0 * Math.sin(ax) + z0 * Math.cos(ax);
    const x2 = x0 * Math.cos(ay) + z1 * Math.sin(ay), z2 = -x0 * Math.sin(ay) + z1 * Math.cos(ay);
    const x3 = x2 * Math.cos(az) - y1 * Math.sin(az), y3 = x2 * Math.sin(az) + y1 * Math.cos(az);
    return [x3 + t[0], y3 + t[1], z2 + t[2]];
  };
}

describe.each([['TypeScript', true], ['Rust/Wasm', false]])('subtração de sólidos — contrato (%s)', (_, forcarTs) => {
  beforeAll(async () => {
    const wasm = readFileSync(new URL('../../../geom/assets/geom_wasm.wasm', import.meta.url));
    expect(await carregarCorposCorteWasm(wasm)).toBe(true);
  });
  const menos = (a: Malha, b: Malha): Malha => subtrairMalha(a, b, forcarTs);
  const cubo = (): Malha => caixa(0, 0, 0, 2, 2, 2);

  it('entradas vazias, sem contato, coberto e cavidade', () => {
    const a = cubo();
    expect(menos(vazia(), a).indices).toEqual([]);
    for (const b of [vazia(), caixa(5, 5, 5, 6, 6, 6), caixa(2.5, 0, 0, 3, 2, 2)]) {
      const r = menos(a, b);
      expect(nTri(r)).toBe(nTri(a));
      expect(volumeDaMalha(r)).toBeCloseTo(8, 12);
    }
    expect(menos(a, caixa(-1, -1, -1, 3, 3, 3)).indices).toEqual([]);
    expect(menos(a, cubo()).indices).toEqual([]);
    const oco = menos(a, caixa(0.5, 0.5, 0.5, 1.5, 1.5, 1.5));
    conferir(oco);
    expect(volumeDaMalha(oco)).toBeCloseTo(7, 9);
    expect(nTri(oco)).toBe(24);
  });

  it.each([
    ['atravessado', [0.5, 0.5, -1, 1.5, 1.5, 3], 6, 24 + 4 * 1 * 2 - 2],
    ['encostado por fora não corta', [2, 0.5, 0.5, 3, 1.5, 1.5], 8, 24],
    ['face comum por dentro abre o vão, sem película', [1, 0.5, 0.5, 2, 1.5, 1.5], 7, null],
    ['duas faces alinhadas (entalhe na quina)', [1, 1, -1, 3, 3, 3], 6, null],
    ['três faces alinhadas (fatia de ponta a ponta)', [0, 0, 0, 1, 2, 2], 4, 12],
    ['rente à base e ao topo', [0.5, -1, 0, 1.5, 3, 2], 4, 24],
    ['encostado só numa aresta', [2, 2, 0, 3, 3, 2], 8, 12],
    ['encostado só num canto', [2, 2, 2, 3, 3, 3], 8, 12],
  ] as const)('coplanares: %s', (_nome, c, volume, triangulos) => {
    const r = menos(cubo(), caixa(...(c as unknown as [number, number, number, number, number, number])));
    conferir(r);
    expect(Math.abs(volumeDaMalha(r) - volume)).toBeLessThan(1e-6 * volume);
    if (triangulos !== null) expect(nTri(r)).toBeLessThanOrEqual(triangulos + 4);
    if (volume === 8) expect(area(r)).toBeCloseTo(24, 9);
  });

  it('face comum: a área é a do sólido com o vão aberto, sem face dupla', () => {
    // 24 do cubo − 1 da boca + 5 das paredes do nicho.
    expect(area(menos(cubo(), caixa(1, 0.5, 0.5, 2, 1.5, 1.5)))).toBeCloseTo(28, 9);
  });

  it('furo cilíndrico: volume do polígono facetado e normais do corte invertidas e suaves', () => {
    const a = caixa(0, 0, 0, 2, 2, 0.5);
    const n = 24, r0 = 0.4;
    const b = prisma(poligono(1, 1, r0, n), -0.5, 1);
    // Normais suaves (radiais) nas faces laterais do cortante.
    for (let i = 0; i < b.positions.length; i += 3) {
      if (Math.abs(b.normals[i + 2]!) > 0.5) continue;
      const dx = b.positions[i]! - 1, dy = b.positions[i + 1]! - 1, l = Math.hypot(dx, dy);
      b.normals[i] = dx / l; b.normals[i + 1] = dy / l;
    }
    const r = menos(a, b);
    conferir(r);
    const v = 2 - areaPoligono(r0, n) * 0.5;
    expect(Math.abs(volumeDaMalha(r) - v)).toBeLessThan(1e-6 * v);
    let parede = 0;
    for (let i = 0; i < r.positions.length; i += 3) {
      const dx = r.positions[i]! - 1, dy = r.positions[i + 1]! - 1;
      if (Math.abs(r.normals[i + 2]!) > 0.5 || Math.hypot(dx, dy) > r0 + 1e-9) continue;
      parede++;
      // Para dentro do furo, na direção do eixo.
      expect(r.normals[i]! * dx + r.normals[i + 1]! * dy).toBeLessThan(-0.99 * Math.hypot(dx, dy));
    }
    expect(parede).toBeGreaterThanOrEqual(n * 6);
  });

  it('determinística', () => {
    const b = prisma(poligono(1, 1, 0.7, 17), -1, 3, girar(0.2, 0.3, 0.1));
    expect(menos(cubo(), b)).toEqual(menos(cubo(), b));
  });

  it('30 vãos encadeados numa parede: volume exato e sem explosão de triângulos', () => {
    const mover = girar(0, 0, 0.63, [12.3, -4.5, 0]);
    let parede = caixa(0, 0, 0, 30, 0.15, 2.8, mover);
    for (let i = 0; i < 30; i++) {
      // Portas (rentes à base) e janelas alternadas; as vizinhas dividem a mesma linha de verga.
      const porta = i % 2 === 0;
      parede = menos(parede, caixa(i + 0.2, -0.05, porta ? 0 : 1, i + 0.8, 0.2, 2.1, mover));
    }
    conferir(parede);
    const v = 30 * 0.15 * 2.8 - 15 * 0.6 * 0.15 * 2.1 - 15 * 0.6 * 0.15 * 1.1;
    expect(Math.abs(volumeDaMalha(parede) - v)).toBeLessThan(1e-6 * v);
    expect(nTri(parede)).toBeLessThan(900);
  });

  it('entradas pseudoaleatórias em grade (muitas faces coplanares), encadeadas', () => {
    const rnd = aleatorio(20261225);
    for (let caso = 0; caso < 40; caso++) {
      const mover = caso % 2 ? girar(rnd() * 3, rnd() * 3, rnd() * 3, [rnd() * 9, rnd() * 9, rnd()]) : undefined;
      let atual = caixa(0, 0, 0, 2, 2, 2, mover);
      for (let passo = 0; passo < 4; passo++) {
        const faixa = (): [number, number] => {
          const p = Math.round(rnd() * 8) / 4, q = Math.round(rnd() * 8) / 4;
          return p === q ? [p, p + 0.5] : [Math.min(p, q), Math.max(p, q)];
        };
        const [x, y, z] = [faixa(), faixa(), faixa()];
        const b = passo % 2
          ? prisma(poligono(x[0], y[0], 0.2 + rnd() / 2, 3 + Math.floor(rnd() * 14)), z[0] - 0.25, z[1], mover)
          : caixa(x[0], y[0], z[0], x[1], y[1], z[1], mover);
        const r = menos(atual, b);
        expect(abertas(r), `caso ${caso} passo ${passo}`).toBe(0);
        const local = mover ?? ((p: V3) => p);
        for (let i = 0; i < 40; i++) {
          const p = local([rnd() * 2, rnd() * 2, rnd() * 2]);
          expect(dentro(r, p), `caso ${caso} passo ${passo}`).toBe(dentro(atual, p) && !dentro(b, p));
        }
        atual = r;
      }
    }
  }, 120000);

  it('quase coplanares (desvios de 1e-9 m) e coordenadas grandes', () => {
    const rnd = aleatorio(7);
    for (let caso = 0; caso < 30; caso++) {
      const mover = girar(rnd() * 3, rnd() * 3, rnd() * 3, [5e5, -5e5, 100]);
      const g = (): number => Math.round(rnd() * 8) / 4 + (rnd() - 0.5) * 1e-9;
      let atual = caixa(0, 0, 0, 2, 2, 2, mover);
      for (let passo = 0; passo < 4; passo++) {
        const faixa = (): [number, number] => {
          const p = g(), q = g();
          return Math.abs(p - q) < 0.1 ? [p, p + 0.5] : [Math.min(p, q), Math.max(p, q)];
        };
        const [x, y, z] = [faixa(), faixa(), faixa()];
        atual = menos(atual, caixa(x[0], y[0], z[0], x[1], y[1], z[1], mover));
        expect(abertas(atual), `caso ${caso} passo ${passo}`).toBe(0);
      }
    }
  }, 120000);

  it('malha aberta ou com índices inválidos não lança erro', () => {
    const aberta = cubo();
    aberta.indices.splice(0, 6);
    expect(() => menos(aberta, caixa(1, 1, 1, 3, 3, 3))).not.toThrow();
    expect(() => menos(cubo(), aberta)).not.toThrow();
    const ruim = cubo();
    ruim.indices.push(999, 1000, 1001);
    ruim.positions[0] = Number.NaN;
    const r = menos(ruim, caixa(1, 1, 1, 3, 3, 3));
    expect(r.normals.every(Number.isFinite)).toBe(true);
  });
});

describe('subtração de sólidos — TypeScript e Rust dão a mesma malha', () => {
  it('cilindros inclinados em cadeia', async () => {
    const wasm = readFileSync(new URL('../../../geom/assets/geom_wasm.wasm', import.meta.url));
    expect(await carregarCorposCorteWasm(wasm)).toBe(true);
    const rnd = aleatorio(99);
    let atual = caixa(0, 0, 0, 2, 2, 2);
    for (let passo = 0; passo < 8; passo++) {
      const b = prisma(poligono(0, 0, 0.1 + rnd() / 3, 3 + Math.floor(rnd() * 20)), -1.5, 1.5,
        girar(rnd() * 3, rnd() * 3, rnd() * 3, [rnd() * 2, rnd() * 2, rnd() * 2]));
      const ts = subtrairMalha(atual, b, true), rs = subtrairMalha(atual, b, false);
      expect(rs.indices.length).toBe(ts.indices.length);
      expect(Math.abs(volumeDaMalha(rs) - volumeDaMalha(ts))).toBeLessThan(1e-6 * volumeDaMalha(ts));
      ts.positions.forEach((v, i) => expect(Math.abs(rs.positions[i]! - v)).toBeLessThan(1e-9));
      conferir(ts);
      atual = ts;
    }
  });
});
