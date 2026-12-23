import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { carregarCorposCorteWasm, ringArea, type Ring } from '@hestia/geom';
import { subtrairMalha, volumeDaMalha } from './corposCsg.ts';
import type { Malha } from './malha.ts';
import { GRADE_FINA, silhuetaDeAneis } from './silhuetaDeTriangulos.ts';
import { lacosDoCorte, projetarCorposAlemDoPlano } from './cortarCorpos.ts';
import type { CorpoResolvido } from './corposTipos.ts';

function caixaMalha(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Malha {
  const faces: Array<[[number, number, number], Array<[number, number, number]>]> = [
    [[0, 0, -1], [[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]]],
    [[0, 0, 1], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]],
    [[0, -1, 0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]],
    [[0, 1, 0], [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]]],
    [[-1, 0, 0], [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]],
    [[1, 0, 0], [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]],
  ];
  const m: Malha = { positions: [], normals: [], indices: [], pecaDoTriangulo: [] };
  for (const [n, q] of faces) {
    const base = m.positions.length / 3;
    for (const p of q) {
      m.positions.push(...p);
      m.normals.push(...n);
    }
    m.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    m.pecaDoTriangulo.push(0, 0);
  }
  return m;
}

function areaDoContorno(flat: number[]): number {
  const anel: Ring = [];
  for (let i = 0; i + 1 < flat.length; i += 2) anel.push({ x: flat[i]!, y: flat[i + 1]! });
  return Math.abs(ringArea(anel));
}

function corpoCaixa(w: number, d: number, h: number): CorpoResolvido {
  return {
    id: 'b',
    nome: 'Caixa',
    indice: 1,
    papel: 'corpo',
    origem: [0, 0, 0],
    rotacao: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    vazio: false,
    material: null,
    detalhe3d: null,
    vistas: null,
    grupo: null,
    forma: {
      tipo: 'extrusao',
      perfil: { externo: [0, 0, w, 0, w, d, 0, d], furos: [] },
      comprimento: h,
    },
  };
}

describe('paridade corpos CSG, silhueta e corte (TypeScript vs Rust/Wasm)', () => {
  beforeAll(async () => {
    const wasm = readFileSync(new URL('../../../geom/assets/geom_wasm.wasm', import.meta.url));
    const ok = await carregarCorposCorteWasm(wasm);
    expect(ok).toBe(true);
  });

  it('subtrairMalha produz o mesmo volume e contagem coerente em TS e Rust', () => {
    const a = caixaMalha(0, 0, 0, 2, 2, 2);
    const b = caixaMalha(0.5, 0.5, -0.5, 1.5, 1.5, 2.5);
    const ts = subtrairMalha(a, b, true);
    const rs = subtrairMalha(a, b, false);
    expect(Math.abs(volumeDaMalha(ts) - 6)).toBeLessThan(1e-6);
    expect(Math.abs(volumeDaMalha(rs) - volumeDaMalha(ts))).toBeLessThan(1e-6);
    expect(rs.indices.length).toBeGreaterThan(0);

    // Entrada vazia
    const vazio: Malha = { positions: [], normals: [], indices: [], pecaDoTriangulo: [] };
    expect(volumeDaMalha(subtrairMalha(a, vazio, false))).toBeCloseTo(volumeDaMalha(a), 6);
  });

  it('silhuetaDeAneis une quadrados adjacentes e sobrepostos com a mesma área em TS e Rust', () => {
    const q = (x: number, y: number): Ring => [
      { x, y }, { x: x + 1, y }, { x: x + 1, y: y + 1 }, { x, y: y + 1 },
    ];
    const casos: Ring[][] = [
      [q(0, 0), q(1, 0)],
      [q(0, 0), q(0.5, 0.5), q(1, 0)],
      [],
    ];
    for (const aneis of casos) {
      const ts = silhuetaDeAneis(aneis, GRADE_FINA, true);
      const rs = silhuetaDeAneis(aneis, GRADE_FINA, false);
      expect(rs.length).toBe(ts.length);
      const areaTs = ts.reduce((s, c) => s + areaDoContorno(c), 0);
      const areaRs = rs.reduce((s, c) => s + areaDoContorno(c), 0);
      expect(Math.abs(areaRs - areaTs)).toBeLessThan(1e-5);
    }
  });

  it('lacosDoCorte e projetarCorposAlemDoPlano batem entre TS e Rust (normal e espelhada)', () => {
    const corpos = [corpoCaixa(2, 2, 3)];
    const planos = [
      { origem: [0, 1, 0] as [number, number, number], normal: [0, 1, 0] as [number, number, number] },
      { origem: [1, 0, 0] as [number, number, number], normal: [1, 1, 0] as [number, number, number] },
    ];
    const matrizes = [
      [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      // Espelhada no eixo X
      [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 0, 0, 1],
    ];
    for (const plano of planos) {
      for (const m of matrizes) {
        const lTs = lacosDoCorte(corpos, plano, m, true);
        const lRs = lacosDoCorte(corpos, plano, m, false);
        expect(lRs.length).toBe(lTs.length);
        for (let i = 0; i < lTs.length; i++) {
          expect(lRs[i]!.length).toBe(lTs[i]!.length);
          for (let j = 0; j < lTs[i]!.length; j++) {
            expect(lRs[i]![j]!.length).toBe(lTs[i]![j]!.length);
          }
        }
        const aTs = projetarCorposAlemDoPlano(corpos, plano, 5, m, true);
        const aRs = projetarCorposAlemDoPlano(corpos, plano, 5, m, false);
        expect(aRs.length).toBe(aTs.length);
        const areaTs = aTs.reduce((s, c) => s + areaDoContorno(c), 0);
        const areaRs = aRs.reduce((s, c) => s + areaDoContorno(c), 0);
        expect(Math.abs(areaRs - areaTs)).toBeLessThan(1e-4);
      }
    }
  });
});
