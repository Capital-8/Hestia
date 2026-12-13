import { familiaDaBiblioteca, type Familia, type Valor } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { malhaDosCorpos } from './corposMalha.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Lençol e travesseiros da cama geradora (0.2.9): o pano cobre o colchão e a base sem entrar em nenhum deles, nem na
 * cabeceira, para qualquer tamanho; os travesseiros ficam dentro da largura do colchão e encostam na cabeceira sem
 * atravessá-la. As caixas vêm das malhas dos próprios corpos; os raios das quinas (30 mm da base, 40 mm do colchão)
 * são literais da família.
 */

const biblioteca = (id: string): Familia | undefined => familiaDaBiblioteca(id);

interface Caixa { min: [number, number, number]; max: [number, number, number] }

function extremosPorCorpo(tipo: string, valores: Record<string, Valor>): { caixas: Map<string, Caixa>; verts: Map<string, number[]>; frente: (z: number) => number } {
  const f = familiaDaBiblioteca('fam_gerador_cama')!;
  const r = resolverFamilia(f, { tipoId: tipo, valores, biblioteca });
  expect(r.erros).toEqual([]);
  const corpos = r.corpos ?? [];
  const m = malhaDosCorpos(corpos).solidas;
  const ids = corpos.map((c) => c.id);
  const caixas = new Map<string, Caixa>();
  const verts = new Map<string, number[]>();
  for (let t = 0; t < m.indices.length / 3; t++) {
    const id = ids[m.pecaDoTriangulo[t]!]!;
    const c = caixas.get(id) ?? { min: [1e9, 1e9, 1e9] as [number, number, number], max: [-1e9, -1e9, -1e9] as [number, number, number] };
    const lista = verts.get(id) ?? [];
    for (let k = 0; k < 3; k++) {
      const v = m.indices[t * 3 + k]!;
      const p = [m.positions[v * 3]!, m.positions[v * 3 + 1]!, m.positions[v * 3 + 2]!];
      lista.push(p[0]!, p[1]!, p[2]!);
      for (let a = 0; a < 3; a++) { c.min[a] = Math.min(c.min[a]!, p[a]!); c.max[a] = Math.max(c.max[a]!, p[a]!); }
    }
    caixas.set(id, c);
    verts.set(id, lista);
  }
  // Frente da cabeceira: reta pelos pontos mais à frente em duas cotas (baixa e alta).
  const cab = verts.get('cabeceiraEstofada') ?? [];
  const minY = (z0: number, z1: number): { y: number; z: number } => {
    let melhor = { y: 1e9, z: 0 };
    for (let i = 0; i < cab.length; i += 3) if (cab[i + 2]! >= z0 && cab[i + 2]! <= z1 && cab[i + 1]! < melhor.y) melhor = { y: cab[i + 1]!, z: cab[i + 2]! };
    return melhor;
  };
  const c = caixas.get('cabeceiraEstofada')!;
  const baixo = minY(c.min[2] - 1e-6, c.min[2] + 0.02);
  const alto = minY(c.max[2] - 0.02, c.max[2] + 1e-6);
  const frente = (z: number): number => baixo.y + ((alto.y - baixo.y) * (z - baixo.z)) / (alto.z - baixo.z);
  return { caixas, verts, frente };
}

/** Ponto dentro de um prisma de planta retangular de quinas arredondadas (raio `r`), com folga `tol` para dentro. */
function dentro(p: [number, number, number], c: Caixa, r: number, tol: number): boolean {
  const [x, y, z] = p;
  if (z <= c.min[2] + tol || z >= c.max[2] - tol) return false;
  const cx = (c.min[0] + c.max[0]) / 2;
  const cy = (c.min[1] + c.max[1]) / 2;
  const hx = (c.max[0] - c.min[0]) / 2 - tol;
  const hy = (c.max[1] - c.min[1]) / 2 - tol;
  const dx = Math.abs(x - cx);
  const dy = Math.abs(y - cy);
  if (dx >= hx || dy >= hy) return false;
  const ex = dx - (hx - r);
  const ey = dy - (hy - r);
  if (ex > 0 && ey > 0) return ex * ex + ey * ey < r * r;
  return true;
}

const CASOS: ReadonlyArray<readonly [string, string, Record<string, Valor>]> = [
  ['solteiro', 'solteiro', {}],
  ['casal', 'casal', {}],
  ['queen', 'queen', {}],
  ['king', 'king', {}],
  ['colchão alto, base alta e caimento longo', 'casal', { hColchao: 320, hBase: 260, caimento: 500 }],
  ['caimento curto sem dobra', 'casal', { caimento: 100, dobraLencol: false }],
  ['cabeceira inclinada', 'queen', { inclinacaoCabeceira: 12 }],
];

describe('cama: lençol e travesseiros', () => {
  for (const [nome, tipo, valores] of CASOS) {
    it(`${nome}: o lençol não entra no colchão, na base nem na cabeceira`, () => {
      const { caixas, verts, frente } = extremosPorCorpo(tipo, valores);
      const lencol = verts.get('lencol')!;
      expect(lencol.length).toBeGreaterThan(300);
      const base = caixas.get('base')!;
      const caixa = caixas.get('colchaoCaixa')!;
      const topo = caixas.get('colchao')!;
      // A camada de topo é abaulada: nas bordas ela fica até 15 mm abaixo do pico; acima do miolo o pano precisa passar do pico.
      const topoBorda: Caixa = { min: topo.min, max: [topo.max[0], topo.max[1], topo.max[2] - 0.015] };
      let dentroBase = 0;
      let abaixoDoPico = 0;
      let dentroColchao = 0;
      let dentroCabeceira = 0;
      for (let i = 0; i < lencol.length; i += 3) {
        const p: [number, number, number] = [lencol[i]!, lencol[i + 1]!, lencol[i + 2]!];
        if (dentro(p, base, 0.03, 0.0002)) dentroBase++;
        if (dentro(p, caixa, 0.04, 0.0002) || dentro(p, topoBorda, 0.04, 0.0002)) dentroColchao++;
        if (p[1] > frente(p[2]) + 0.0005) dentroCabeceira++;
        const sobreMiolo = p[0] > topo.min[0] + 0.03 && p[0] < topo.max[0] - 0.03 && p[1] > topo.min[1] + 0.03 && p[1] < topo.max[1] - 0.03;
        if (sobreMiolo && p[2] < topo.max[2]) abaixoDoPico++;
      }
      expect(dentroBase).toBe(0);
      expect(dentroColchao).toBe(0);
      expect(dentroCabeceira).toBe(0);
      expect(abaixoDoPico).toBe(0);
      // Cobre o topo e passa da borda do colchão em todos os lados que caem (pé e laterais).
      const l = caixas.get('lencol')!;
      expect(l.min[0]).toBeLessThan(caixa.min[0]);
      expect(l.max[0]).toBeGreaterThan(caixa.max[0]);
      expect(l.min[1]).toBeLessThan(caixa.min[1]);
      expect(l.max[2]).toBeGreaterThan(topo.max[2]);
    });

    it(`${nome}: os travesseiros ficam dentro do colchão, apoiados e sem atravessar a cabeceira`, () => {
      const { caixas, verts, frente } = extremosPorCorpo(tipo, valores);
      const caixa = caixas.get('colchaoCaixa')!;
      const travesseiro = caixas.get('travesseiro')!;
      expect(travesseiro.min[0]).toBeGreaterThan(caixa.min[0]);
      expect(travesseiro.max[0]).toBeLessThan(caixa.max[0]);
      const v = verts.get('travesseiro')!;
      for (let i = 0; i < v.length; i += 3) expect(v[i + 1]!).toBeLessThanOrEqual(frente(v[i + 2]!) + 0.0015);
      // Apoiado: a parte mais baixa fica entre o topo do colchão e 25 mm acima (pano e dobra).
      const topo = caixas.get('colchao')!.max[2];
      expect(travesseiro.min[2]).toBeGreaterThan(topo - 0.01);
      expect(travesseiro.min[2]).toBeLessThan(topo + 0.03);
    });
  }
});
