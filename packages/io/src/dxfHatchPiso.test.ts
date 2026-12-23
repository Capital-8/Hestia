import { describe, expect, it } from 'vitest';
import { dxfHatchPatterns, dxfPatternLines } from './dxfHatch.ts';

const comprimento = (v: { x: number; y: number }): number => Math.hypot(v.x, v.y);

describe('DXF dos padrões de piso em tamanho real', () => {
  it('cerâmica em grade: duas retas ortogonais a 0,6 m, sem tracejado', () => {
    const linhas = dxfPatternLines('tileGrid', { tamanho: { larguraM: 0.6, alturaM: 0.6 } });
    expect(linhas).toHaveLength(2);
    expect(linhas.map((l) => l.angle).sort((a, b) => a - b)).toEqual([0, 90]);
    for (const l of linhas) {
      expect(comprimento(l.offset)).toBeCloseTo(0.6, 9);
      expect(l.dashes).toEqual([]);
    }
    expect(dxfHatchPatterns('tileGrid', { tamanho: { larguraM: 0.6, alturaM: 0.6 } }).map((h) => h.pattern)).toEqual(['HESTIA_TILEGRID']);
  });

  it('deck/madeira: juntas de topo tracejadas no passo da régua, defasadas meia régua entre fiadas', () => {
    const linhas = dxfPatternLines('planks', { tamanho: { larguraM: 0.15, alturaM: 1.2 } });
    expect(linhas).toHaveLength(3);
    const horiz = linhas.find((l) => l.angle === 0)!;
    expect(comprimento(horiz.offset)).toBeCloseTo(0.15, 9);
    expect(horiz.dashes).toEqual([]);
    const vert = linhas.filter((l) => l.angle === 90);
    expect(vert).toHaveLength(2);
    for (const l of vert) {
      expect(comprimento(l.offset)).toBeCloseTo(1.2, 9);
      expect(l.dashes).toHaveLength(2);
      expect(Math.abs(l.dashes[0]!)).toBeCloseTo(0.15, 9);
      expect(Math.abs(l.dashes[1]!)).toBeCloseTo(0.15, 9);
    }
    const a = vert[0]!;
    const b = vert[1]!;
    const ax = a.base?.x ?? 0;
    const ay = a.base?.y ?? 0;
    const bx = b.base?.x ?? 0;
    const by = b.base?.y ?? 0;
    expect(Math.abs(Math.abs(bx - ax) - 0.6)).toBeLessThan(1e-9);
    expect(Math.abs(Math.abs(by - ay) - 0.15)).toBeLessThan(1e-9);
    expect(dxfHatchPatterns('planks', { tamanho: { larguraM: 0.15, alturaM: 1.2 } }).map((h) => h.pattern)).toEqual(['HESTIA_PLANKS']);
  });

  it('material cortado: a hachura cruzada continua a 45°/135°', () => {
    const linhas = dxfPatternLines('cross', 0.05);
    expect(linhas.map((l) => l.angle).sort((a, b) => a - b)).toEqual([45, 135]);
  });
});
