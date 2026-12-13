import { describe, expect, it } from 'vitest';
import { createEmptyProject, makePool, type Pool, type Project } from '@hestia/model';
import { poolOps, poolPlanArea, poolSelectionOps } from './pools.ts';
import { defaultPaint } from './style.ts';
import { LIGHT } from './types.ts';

/*
 * Planta da piscina (item 5): contorno externo, borda, linha d’água tracejada, símbolo e rótulo. As cores e as medidas
 * de referência são literais do tipo de alvenaria (4×8, borda 0,3 m) e do material de água `mat_agua`.
 */

const PISCINA: Pool = {
  ...makePool({ id: 'p1', levelId: 'lv_0', typeId: 'pool_alvenaria', mark: 'PI-01', params: { center: { x: 0, y: 0 }, width: 4, length: 8 } }),
  order: 0,
};

const projeto = (pool: Pool = PISCINA): Project => {
  const p = createEmptyProject('Teste');
  p.elements[pool.id] = pool;
  return p;
};

const ops = (pool: Pool = PISCINA, hidden?: ReadonlySet<string>) => poolOps(projeto(pool), 'lv_0', hidden, LIGHT, false, defaultPaint('pool', 1), 100);

describe('desenho de planta da piscina', () => {
  it('pinta a borda e a água translúcida, na cor do material', () => {
    const o = ops();
    expect(o.fills).toHaveLength(2);
    expect(o.fills[1]!.color).toBe('#3f9fd0');
    expect(o.fills[1]!.alpha).toBeCloseTo(0.55, 6);
    expect(o.fills[1]!.contour).toBe(false);
  });

  it('contorno externo fechado, linha d’água tracejada e símbolo de dreno e iluminação', () => {
    const o = ops();
    expect(o.strokes).toHaveLength(4);
    expect(o.strokes[0]).toMatchObject({ closed: true, alpha: 1 });
    expect(o.strokes[0]!.pts).toHaveLength(4);
    expect(o.strokes[1]).toMatchObject({ closed: true, dash: [6, 3] });
    expect(o.strokes[1]!.pts).toHaveLength(4);
    expect(o.strokes[2]!.pts).toHaveLength(12);
    expect(o.strokes[3]!.pts).toHaveLength(12);
  });

  it('rótulo com a marca da piscina no centro do contorno', () => {
    const o = ops();
    expect(o.labels).toHaveLength(1);
    expect(o.labels[0]).toMatchObject({ text: 'PI-01', center: true });
    expect(o.labels[0]!.at.x).toBeCloseTo(0, 6);
    expect(o.labels[0]!.at.y).toBeCloseTo(0, 6);
  });

  it('piscina oculta não desenha nada; nível diferente também não', () => {
    expect(ops(PISCINA, new Set(['p1']))).toEqual({ fills: [], strokes: [], labels: [] });
    const outroNivel = { ...PISCINA, levelId: 'lv_1' };
    expect(poolOps(projeto(outroNivel), 'lv_0', undefined, LIGHT, false, defaultPaint('pool', 1), 100)).toEqual({ fills: [], strokes: [], labels: [] });
  });

  it('sem marca usa o código do tipo como rótulo', () => {
    const semMarca = { ...PISCINA, mark: '' };
    expect(ops(semMarca).labels[0]!.text).toBe('PIS-ALV');
  });

  it('contorno livre é desenhado como o gravado', () => {
    const livre: Pool = {
      ...PISCINA,
      shape: 'free',
      boundary: [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 4, y: 3 },
      ],
    };
    const o = ops(livre);
    expect(o.strokes[0]!.pts).toEqual(livre.boundary);
  });
});

describe('seleção e área em planta', () => {
  it('a área em planta é a do contorno externo (32 m²)', () => {
    expect(poolPlanArea(projeto(), PISCINA)).toBeCloseTo(32, 6);
  });

  it('selecionar reforça só o contorno da piscina pedida', () => {
    const selecionadas = poolSelectionOps(projeto(), 'lv_0', ['p1'], LIGHT);
    expect(selecionadas).toHaveLength(1);
    expect(selecionadas[0]).toMatchObject({ closed: true, widthPx: 3, alpha: 1 });
    expect(poolSelectionOps(projeto(), 'lv_0', ['outra'], LIGHT)).toEqual([]);
  });
});
