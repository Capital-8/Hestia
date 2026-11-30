import { describe, expect, it } from 'vitest';
import {
  LEVEL_HEAD_RADIUS_MM,
  sectionLevelHeadShape,
  pickSectionLevel,
  pickSectionLevelGrip,
  sectionLevelGrips,
  sectionLevelHeadBox,
  sectionLevelHighlightOps,
  sectionLevelLine,
  sectionLevelNeighbors,
} from './levelSelection.ts';

const result = {
  length: 6,
  levels: [
    { levelId: 'lv_1', name: 'N1', z: 3 },
    { levelId: 'lv_0', name: 'N0', z: 0 },
    { levelId: 'lv_2', name: 'N2', z: 6.5 },
  ],
};

describe('linha de nível no corte', () => {
  it('sem extensão, a linha atravessa a vista com folga de 0,5 m; com extensão, usa a gravada', () => {
    expect(sectionLevelLine(6, undefined, 'lv_0')).toEqual({ x0: -0.5, x1: 6.5 });
    expect(sectionLevelLine(6, { lv_0: { a: 5, b: 1 } }, 'lv_0')).toEqual({ x0: 1, x1: 5 });
  });

  it('pega a linha pela distância ao segmento e devolve o nível mais próximo', () => {
    expect(pickSectionLevel(result, undefined, { x: 2, y: 3.02 }, 0.05)).toBe('lv_1');
    expect(pickSectionLevel(result, undefined, { x: 2, y: 0.02 }, 0.05)).toBe('lv_0');
    expect(pickSectionLevel(result, undefined, { x: 2, y: 1.5 }, 0.05)).toBeNull();
  });

  it('não pega fora da extensão gravada, mas pega na cabeça do símbolo', () => {
    const ext = { lv_1: { a: 1, b: 3 } };
    expect(pickSectionLevel(result, ext, { x: 5, y: 3 }, 0.05)).toBeNull();
    expect(pickSectionLevel(result, ext, { x: 2, y: 3 }, 0.05)).toBe('lv_1');
    const h = sectionLevelHeadBox(3, 3, 100);
    expect(pickSectionLevel(result, ext, { x: 3, y: h.maxY - 0.01 }, 0.001, 100)).toBe('lv_1');
  });

  it('restringe a um nível quando pedido', () => {
    expect(pickSectionLevel(result, undefined, { x: 2, y: 3 }, 0.05, 100, 'lv_0')).toBeNull();
    expect(pickSectionLevel(result, undefined, { x: 2, y: 3 }, 0.05, 100, 'lv_1')).toBe('lv_1');
  });

  it('alças das pontas na cota do nível, com prévia de cota', () => {
    const g = sectionLevelGrips(result, { lv_1: { a: 4, b: 1 } }, 'lv_1')!;
    expect(g.min).toEqual({ x: 1, y: 3 });
    expect(g.max).toEqual({ x: 4, y: 3 });
    expect(sectionLevelGrips(result, undefined, 'lv_1', 3.4)!.max.y).toBe(3.4);
    expect(sectionLevelGrips(result, undefined, 'zz')).toBeNull();
    expect(pickSectionLevelGrip(result, undefined, 'lv_1', { x: 6.45, y: 3.01 }, 0.1)).toBe('max');
    expect(pickSectionLevelGrip(result, undefined, 'lv_1', { x: -0.45, y: 3 }, 0.1)).toBe('min');
    expect(pickSectionLevelGrip(result, undefined, 'lv_1', { x: 3, y: 3 }, 0.1)).toBeNull();
  });

  it('realce: linha cheia na cota (ou na prévia), cabeça, duas alças de ponta, bolinha e raio da quebra', () => {
    const ops = sectionLevelHighlightOps(result, undefined, 'lv_1', 100, '#00f', { zOverride: 3.2 });
    expect(ops).toHaveLength(6);
    expect(ops[0]!.pts.every((p) => p.y === 3.2)).toBe(true);
    expect(ops[0]!.dash).toBeUndefined();
    expect(sectionLevelHighlightOps(result, undefined, 'zz', 100, '#00f')).toEqual([]);
  });

  it('o realce desenha o círculo do símbolo centrado na ponta da linha, e a forma reutiliza o alvo da planta', () => {
    const ops = sectionLevelHighlightOps(result, undefined, 'lv_1', 100, '#00f');
    const circulo = ops[1]!;
    const tip = { x: 6.5, y: 3 };
    const r = LEVEL_HEAD_RADIUS_MM * 0.1;
    expect(circulo.closed).toBe(true);
    for (const p of circulo.pts) expect(Math.hypot(p.x - tip.x, p.y - tip.y)).toBeCloseTo(r, 9);
    const forma = sectionLevelHeadShape(tip, 100);
    expect(forma.circle).toEqual(circulo.pts);
    expect(forma.quadrants).toHaveLength(2);
    expect(forma.quadrants[0]![0]).toEqual(tip);
    expect(forma.quadrants[1]![0]).toEqual(tip);
  });

  it('realce em modo hover: só a linha e a cabeça, mais finas e translúcidas, sem as alças da seleção', () => {
    const ops = sectionLevelHighlightOps(result, undefined, 'lv_1', 100, '#5b9bf0', { style: 'hover' });
    expect(ops).toHaveLength(2);
    expect(ops.every((o) => o.color === '#5b9bf0' && o.alpha === 0.55)).toBe(true);
    expect(ops[0]!.widthPx).toBe(1.5);
    expect(ops[1]!.widthPx).toBe(1);
  });

  it('vizinhos pela cota, não pela ordem da lista', () => {
    const n = sectionLevelNeighbors(result.levels, 'lv_1');
    expect(n.below?.levelId).toBe('lv_0');
    expect(n.above?.levelId).toBe('lv_2');
    expect(sectionLevelNeighbors(result.levels, 'lv_0').below).toBeNull();
    expect(sectionLevelNeighbors(result.levels, 'lv_2').above).toBeNull();
    expect(sectionLevelNeighbors(result.levels, 'zz')).toEqual({ below: null, above: null });
  });
});
