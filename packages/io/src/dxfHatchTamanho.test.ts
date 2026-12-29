import { describe, expect, it } from 'vitest';
import { dxfHatchPatterns, dxfPatternLines } from './dxfHatch.ts';

const comprimento = (v: { x: number; y: number }): number => Math.hypot(v.x, v.y);

describe('HATCH em tamanho real no DXF', () => {
  it('horizontal: o deslocamento entre linhas mede a largura pedida em metros', () => {
    const linhas = dxfPatternLines('horizontal', 0.05, 0, { larguraM: 0.3, alturaM: 1.2 });
    expect(linhas).toHaveLength(1);
    expect(comprimento(linhas[0]!.offset)).toBeCloseTo(0.3, 9);
    expect(linhas[0]!.angle).toBe(0);
  });

  it('fiadas de tijolo: altura 0,065 m nas linhas horizontais e 0,24 m no passo vertical das juntas', () => {
    const linhas = dxfPatternLines('exposedBrick', { tamanho: { larguraM: 0.24, alturaM: 0.065 } });
    const horiz = linhas.find((l) => l.angle === 0)!;
    const vert = linhas.find((l) => l.angle === 90)!;
    expect(comprimento(horiz.offset)).toBeCloseTo(0.065, 9);
    expect(comprimento(vert.offset)).toBeCloseTo(0.24, 9);
    expect(vert.dashes.map(Math.abs)).toEqual([0.065, 0.065]);
  });

  it('aceita o tamanho como segundo argumento e mantém um padrão por camada do concreto armado', () => {
    const linhas = dxfPatternLines('horizontal', { larguraM: 0.4, alturaM: 0.8 });
    expect(comprimento(linhas[0]!.offset)).toBeCloseTo(0.4, 9);
    const armado = dxfHatchPatterns('rcConcrete', { larguraM: 1, alturaM: 1 });
    expect(armado.map((h) => h.pattern)).toEqual(['AR-CONC', 'ANSI31']);
  });
});
