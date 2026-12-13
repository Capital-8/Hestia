import type { Ponto3 } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { arrastarPontoCaminho, deslocarFormula, projetarCaminhoTela } from './familiaCaminhoTela.ts';

/* 0.2.9: caminho da varredura editável por pontos na tela (planta X, Y) além da tabela. */

describe('projeção do caminho na tela', () => {
  const caixa = { largura: 280, altura: 180, margem: 16 };

  it('mantém os pontos dentro do quadro, com o Y do mundo para cima e a mesma escala nos dois eixos', () => {
    const proj = projetarCaminhoTela([[0, 0, 0], [200, 0, 0], [200, 100, 0]], caixa);
    expect(proj.pontos).toHaveLength(3);
    for (const p of proj.pontos) {
      expect(p.x).toBeGreaterThanOrEqual(16 - 1e-9);
      expect(p.x).toBeLessThanOrEqual(280 - 16 + 1e-9);
      expect(p.y).toBeGreaterThanOrEqual(16 - 1e-9);
      expect(p.y).toBeLessThanOrEqual(180 - 16 + 1e-9);
    }
    expect(proj.pontos[0]!.y).toBeGreaterThan(proj.pontos[2]!.y);
    expect(proj.pontos[0]!.x).toBeLessThan(proj.pontos[1]!.x);
    expect(proj.escala).toBeGreaterThan(0);
  });

  it('pontos coincidentes não dividem por zero: ficam no centro do quadro', () => {
    const proj = projetarCaminhoTela([[50, 50, 0], [50, 50, 0]], caixa);
    expect(proj.pontos[0]!.x).toBeCloseTo(140, 6);
    expect(proj.pontos[0]!.y).toBeCloseTo(90, 6);
    expect(proj.escala).toBeGreaterThan(0);
  });
});

describe('arrasto de um ponto', () => {
  it('soma o deslocamento como fórmula, com sinal e sem perder o Z', () => {
    expect(deslocarFormula('L / 2', 20)).toBe('(L / 2) + 20');
    expect(deslocarFormula('L / 2', -20)).toBe('(L / 2) - 20');
    expect(deslocarFormula('L / 2', 0)).toBe('L / 2');
    const ponto: Ponto3 = ['100', '200', 'A'];
    expect(arrastarPontoCaminho(ponto, 10, -5)).toEqual(['(100) + 10', '(200) - 5', 'A']);
  });
});
