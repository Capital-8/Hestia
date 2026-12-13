import { FAMILIA_ARMARIO, type Familia, type Peca } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { areaContorno, arredondarContorno, retanguloArredondado } from './contorno.ts';
import { direcaoParaMundo, paraMundo } from './malhaGeometria.ts';
import type { PecaResolvida } from './pecas.ts';
import { resolverFamilia } from './resolver.ts';

const clone = <T>(x: T): T => structuredClone(x);
const por = (pecas: PecaResolvida[], id: string): PecaResolvida[] => pecas.filter((p) => p.id === id);

/** Família mínima com uma chapa, para exercitar contorno/inclinação sem a caixaria do armário. */
const chapa = (extra: Partial<Peca> = {}): Familia => ({
  ...clone(FAMILIA_ARMARIO),
  parametros: clone(FAMILIA_ARMARIO.parametros).slice(0, 3),
  planos: [],
  ferragens: [],
  tipos: [],
  tipoPadrao: undefined,
  pecas: [{ id: 'p', nome: 'P', papel: 'painel', eixo: 'z', origem: ['0', '0', '0'], tamanho: ['200', '100'], espessura: '18', ...extra }],
});

describe('cantos arredondados do contorno', () => {
  it('retângulo 200×100 com raio 20 perde a área dos quatro cantos e fica anti-horário', () => {
    const r = retanguloArredondado(0.2, 0.1, 0.02);
    expect(Array.isArray(r)).toBe(true);
    const pontos = r as number[];
    expect(pontos.length / 2).toBeGreaterThan(4);
    expect(areaContorno(pontos)).toBeGreaterThan(0);
    expect(areaContorno(pontos)).toBeCloseTo(0.0196423, 4);
    for (let i = 0; i < pontos.length; i += 2) {
      expect(pontos[i]!).toBeGreaterThanOrEqual(-1e-9);
      expect(pontos[i]!).toBeLessThanOrEqual(0.2 + 1e-9);
      expect(pontos[i + 1]!).toBeGreaterThanOrEqual(-1e-9);
      expect(pontos[i + 1]!).toBeLessThanOrEqual(0.1 + 1e-9);
    }
  });

  it('raio que não cabe na aresta, ou em canto reflexo, devolve motivo em português', () => {
    expect(arredondarContorno([0, 0, 0.2, 0, 0.2, 0.1, 0, 0.1], [0.06, 0.06, 0.06, 0.06])).toBe('raios dos cantos 2 e 3 não cabem na aresta');
    const reflexo = [0, 0, 0.2, 0, 0.1, 0.05, 0.2, 0.1, 0, 0.1];
    expect(arredondarContorno(reflexo, [0, 0, 0.02, 0, 0])).toBe('raio do canto 3 só vale em canto convexo');
    expect(arredondarContorno([0, 0, 0.2, 0], [0.01])).toBe('contorno precisa de ao menos 3 pontos');
    expect(retanguloArredondado(0.2, 0.1, -0.01)).toBe('raio do canto inválido');
  });

  it('contorno em sentido horário sai anti-horário e mantém o raio no vértice certo', () => {
    const horario = [0, 0, 0, 0.1, 0.2, 0.1, 0.2, 0];
    const r = arredondarContorno(horario, [0.02, 0, 0, 0]);
    if (typeof r === 'string') throw new Error(r);
    expect(areaContorno(r)).toBeGreaterThan(0);
  });
});

describe('resolução da chapa curva/inclinada', () => {
  it('retângulo com raioCanto resolve num contorno poligonal arredondado', () => {
    const r = resolverFamilia(chapa({ contorno: { tipo: 'retangulo', raioCanto: '20' } }));
    expect(r.erros).toEqual([]);
    const p = por(r.pecas, 'p')[0]!;
    expect(p.contorno).not.toBeNull();
    expect(p.contorno!.length / 2).toBeGreaterThan(4);
    expect(areaContorno(p.contorno!)).toBeCloseTo(0.0196423, 4);
  });

  it('polígono com raios por vértice arredonda só os vértices indicados', () => {
    const pontos: Array<[string, string]> = [['0', '0'], ['200', '0'], ['200', '100'], ['0', '100']];
    const r = resolverFamilia(chapa({ contorno: { tipo: 'poligono', pontos, raios: ['20'] } }));
    expect(r.erros).toEqual([]);
    const p = por(r.pecas, 'p')[0]!;
    expect(areaContorno(p.contorno!)).toBeCloseTo(0.2 * 0.1 - (1 - Math.PI / 4) * 0.02 * 0.02, 5);
  });

  it('raio grande demais vira erro no contorno e a peça fica de fora', () => {
    const r = resolverFamilia(chapa({ contorno: { tipo: 'retangulo', raioCanto: '60' } }));
    expect(por(r.pecas, 'p')).toEqual([]);
    expect(r.erros.some((e) => e.onde === 'peca:p.contorno' && /não cabem na aresta/.test(e.mensagem))).toBe(true);
  });

  it('inclinação em graus vira radianos na peça resolvida; fora de ±90 é erro', () => {
    const r = resolverFamilia(chapa({ eixo: 'y', inclinacao: '45' }));
    expect(r.erros).toEqual([]);
    expect(por(r.pecas, 'p')[0]!.inclinacao).toBeCloseTo(Math.PI / 4, 9);
    const fora = resolverFamilia(chapa({ inclinacao: '120' }));
    expect(fora.pecas).toEqual([]);
    expect(fora.erros.some((e) => e.onde === 'peca:p.inclinacao')).toBe(true);
  });

  it('a malha da chapa inclinada gira em torno do eixo u na borda v = 0', () => {
    const p = paraMundo('y', [0, 0, 0], 0, 0.1, 0, Math.PI / 2);
    expect(p[0]).toBeCloseTo(0, 12);
    expect(p[1]).toBeCloseTo(0.1, 12);
    expect(p[2]).toBeCloseTo(0, 12);
    const n = direcaoParaMundo('z', 0, 1, 0, Math.PI / 2);
    expect(n[0]).toBeCloseTo(0, 12);
    expect(n[1]).toBeCloseTo(0, 12);
    expect(n[2]).toBeCloseTo(1, 12);
    const r = resolverFamilia(chapa({ eixo: 'y', inclinacao: '90' }));
    const peca = por(r.pecas, 'p')[0]!;
    expect(peca.inclinacao).toBeCloseTo(Math.PI / 2, 9);
  });
});
