import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeColumn, makeWall, type ArmaduraDef } from '@hestia/model';
import { resumirArmaduraDosElementos } from './ArmaduraResumoLinha.tsx';

describe('ArmaduraResumoLinha: resumo da seleção', () => {
  it('soma barras e peso por bitola do pilar com armadura', () => {
    const p = createEmptyProject('Resumo');
    p.columnTypes!['ct_conc_20x40'] = {
      ...p.columnTypes!['ct_conc_20x40']!,
      armadura: [
        { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4 },
        { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 },
      ] as ArmaduraDef[],
    };
    const col = { ...makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
    const r = resumirArmaduraDosElementos(p, [col]);
    expect(r.barras).toBe(20);
    expect(r.pesoKg).toBeGreaterThan(0);
    expect(r.porBitola.map((b) => b.bitolaMm)).toEqual(['8', '12.5']);
    expect(r.porBitola.find((b) => b.bitolaMm === '12.5')?.barras).toBe(4);
    expect(r.porBitola.find((b) => b.bitolaMm === '8')?.barras).toBe(16);
    expect(r.avisos).toEqual([]);
  });

  it('devolve vazio sem armadura definida, sem avisos de "sem regras"', () => {
    const p = createEmptyProject('Sem armadura');
    const w = { ...makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }), order: 1 };
    const r = resumirArmaduraDosElementos(p, [w]);
    expect(r).toEqual({ barras: 0, pesoKg: 0, porBitola: [], avisos: [] });
  });
});
