import { applyCommand as aplicar, createEmptyProject, criarFamiliaCaixaria, definirMedidaFinal, type Component } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { caixaDoComponente } from './instancia.ts';

describe('medida final na instância', () => {
  it('família com L=1200 colocada sem values: a caixa tem 1,2 m de largura', () => {
    const familia = criarFamiliaCaixaria();
    expect(definirMedidaFinal(familia, 'L', 1200)).toBeNull();
    const p = createEmptyProject('t');
    aplicar(p, { type: 'upsertFamily', family: familia });
    const c: Component = { id: 'c1', kind: 'component', familyId: familia.id, typeId: null, levelId: p.levels[0]!.id, order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'M' };
    const cx = caixaDoComponente(p, c)!;
    expect(cx.max[0] - cx.min[0]).toBeCloseTo(1.2, 6);
    expect(cx.max[1] - cx.min[1]).toBeCloseTo(0.56, 6);
    expect(cx.max[2] - cx.min[2]).toBeCloseTo(0.72, 6);
  });
});
