import { describe, expect, it } from 'vitest';
import { gerarCortinaCaida } from './tecido.ts';

function volumeAssinado(posicoes: number[], indices: number[]): number {
  let v = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t]! * 3, indices[t + 1]! * 3, indices[t + 2]! * 3];
    const pa = [posicoes[a]!, posicoes[a + 1]!, posicoes[a + 2]!];
    const pb = [posicoes[b]!, posicoes[b + 1]!, posicoes[b + 2]!];
    const pc = [posicoes[c]!, posicoes[c + 1]!, posicoes[c + 2]!];
    v += (pa[0]! * (pb[1]! * pc[2]! - pb[2]! * pc[1]!) - pa[1]! * (pb[0]! * pc[2]! - pb[2]! * pc[0]!) + pa[2]! * (pb[0]! * pc[1]! - pb[1]! * pc[0]!)) / 6;
  }
  return v;
}

describe('gerarCortinaCaida', () => {
  const o = { largura: 0.8, profundidade: 0.1, altura: 2.4, pregas: 10 };
  const m = gerarCortinaCaida(o);
  it('é determinística e cabe na caixa nominal', () => {
    expect(gerarCortinaCaida(o)).toEqual(m);
    for (let i = 0; i < m.posicoes.length; i += 3) {
      expect(m.posicoes[i]!).toBeGreaterThanOrEqual(-1e-9);
      expect(m.posicoes[i]!).toBeLessThanOrEqual(0.8 + 1e-9);
      expect(m.posicoes[i + 1]!).toBeGreaterThanOrEqual(-1e-9);
      expect(m.posicoes[i + 1]!).toBeLessThanOrEqual(0.1 + 1e-9);
      expect(m.posicoes[i + 2]!).toBeGreaterThanOrEqual(-1e-9);
      expect(m.posicoes[i + 2]!).toBeLessThanOrEqual(2.4 + 1e-9);
    }
  });
  it('é uma casca fechada de orientação consistente (volume positivo e pequeno: só a espessura do pano)', () => {
    const v = volumeAssinado(m.posicoes, m.indices);
    expect(v).toBeGreaterThan(0);
    expect(v).toBeLessThan(0.8 * 2.4 * 0.01);
  });
  it('o topo fica preso na altura nominal e a barra sobe onde a prega é funda (barra ondulada)', () => {
    let topo = 0; let barraMin = 1e9; let barraMax = -1e9;
    const nl = 41; const nc = 141;
    for (let i = 0; i < nc; i++) {
      topo = Math.max(topo, m.posicoes[(0 * nc + i) * 3 + 2]!);
      const z = m.posicoes[((nl - 1) * nc + i) * 3 + 2]!;
      barraMin = Math.min(barraMin, z); barraMax = Math.max(barraMax, z);
    }
    expect(topo).toBeCloseTo(2.4, 6);
    expect(barraMin).toBeLessThan(0.002);
    expect(barraMax - barraMin).toBeGreaterThan(0.005);
    expect(barraMax - barraMin).toBeLessThan(0.08);
  });
  it('sementes diferentes dão dobras diferentes e a mesma semente repete', () => {
    expect(gerarCortinaCaida({ ...o, semente: 2 }).posicoes).not.toEqual(m.posicoes);
    expect(gerarCortinaCaida({ ...o, semente: 2 })).toEqual(gerarCortinaCaida({ ...o, semente: 2 }));
  });
  it('as pregas variam de uma para outra (nada de zigue-zague regular)', () => {
    const nc = 141;
    const picos: number[] = [];
    for (let i = 1; i < nc - 1; i++) {
      const y = (k: number): number => m.posicoes[(12 * nc + k) * 3 + 1]!;
      if (y(i) > y(i - 1) && y(i) >= y(i + 1)) picos.push(y(i));
    }
    expect(picos.length).toBeGreaterThanOrEqual(8);
    expect(Math.max(...picos) - Math.min(...picos)).toBeGreaterThan(0.004);
  });
});
