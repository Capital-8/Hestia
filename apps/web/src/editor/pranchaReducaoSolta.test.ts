import { createEmptyProject } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { planejarColocacao, type VistaDeComposicao } from './pranchaComposicao.ts';

describe('redução de folha com desenhos soltos', () => {
  it('uma peça com três desenhos soltos cabe em A3 deitada, mesmo sem caber no bloco único', () => {
    const project = createEmptyProject('Redução');
    const item = (id: string, w: number, h: number): VistaDeComposicao => ({
      vista: { id: `e1:${id}`, tipo: 'outra', elemento: 'e1', w, h, escala: 50, escalavel: false },
      view: { kind: 'armaduraDetail', elementId: 'e1', desenho: id },
    });
    const itens = [item('d1', 100, 250), item('d2', 100, 80), item('d3', 100, 80)];
    const plano = planejarColocacao(project, itens, { nome: 'Detalhe', nova: true, reduzir: true });
    expect(plano?.tipo).toBe('novas');
    if (!plano || plano.tipo !== 'novas') return;
    expect(plano.folhas).toHaveLength(1);
    expect(plano.folhas[0]!.size).toBe('A3');
    expect(plano.folhas[0]!.orientation).toBe('landscape');
    expect(plano.folhas[0]!.viewports).toHaveLength(3);
    expect(plano.folhas[0]!.viewports.map((v) => v.view.kind === 'armaduraDetail' ? v.view.desenho : '')).toEqual(['d1', 'd2', 'd3']);
  });
});
