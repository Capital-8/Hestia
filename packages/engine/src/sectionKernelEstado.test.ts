import { afterEach, describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeWall } from '@hestia/model';
import { gerenciadorFalso } from '../../geom/src/kernel/v2/falso.ts';
import { instalarDespachoKernel, removerDespachoKernel } from './kernelDespacho.ts';
import { computeSection } from './section.ts';
import { SecaoIncremental, estadoDoKernelCorte } from './sectionIncremental.ts';

/**
 * Projeto com parede inclinada (o despacho usa o TS de propósito, E5) para o corte conseguir ser montado mesmo com o
 * kernel ainda carregando parcialmente: a parte antiga fica no cache com o estado `pendente` e precisa ser refeita
 * quando o gerenciador fica pronto.
 */
function projetoInclinado() {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, height: 3, tilt: 15 }) });
  return s.project;
}

const LINHA = { a: { x: 3, y: -2 }, b: { x: 3, y: 4 }, depth: 4 };

afterEach(() => removerDespachoKernel());

describe('corte: o kernel fica pronto depois do primeiro cálculo', () => {
  it('a parte calculada com o kernel pendente é refeita quando ele fica pronto', () => {
    const p = projetoInclinado();
    let ger: ReturnType<typeof gerenciadorFalso>['ger'] | null = null;
    const falso = gerenciadorFalso();
    instalarDespachoKernel({ gerenciador: () => ger, config: () => ({ fatiaA: true, fatiaB: true, sombra: false }) });

    const inc = new SecaoIncremental();
    expect(estadoDoKernelCorte()).toBe('pendente');
    const antes = inc.calcular(p, LINHA);
    expect(inc.recalculados).toBe(p.levels.length);
    expect(antes.cut.length).toBeGreaterThan(0);
    expect(inc.calcular(p, LINHA).cut.length).toBe(antes.cut.length);
    expect(inc.recalculados).toBe(0); // estável enquanto o kernel não muda

    ger = falso.ger;
    expect(estadoDoKernelCorte()).toBe('pronto');
    const depois = inc.calcular(p, LINHA);
    expect(inc.recalculados).toBe(p.levels.length);
    expect(depois.cut.length).toBeGreaterThan(0);
    expect(depois).toEqual(computeSection(p, LINHA));
    // Já estável de novo: a prontidão do kernel não provoca recálculo em cada pedido.
    inc.calcular(p, LINHA);
    expect(inc.recalculados).toBe(0);
  });
});
