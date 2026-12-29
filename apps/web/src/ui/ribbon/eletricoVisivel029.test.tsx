import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createEmptyProject } from '@hestia/model';
import { useUi } from '../../editor/state.ts';
import type { RibbonCtx } from './actions.ts';
import { prioridadeDoPainel } from './panelPriority.ts';
import { PanelView } from './parts.tsx';
import { painelEletrico } from './sistemas/eletrico.ts';

/*
 * Vistoria elétrica 11/12 (A1/A2): o grupo Elétrico ia para "Mais painéis" mesmo a 1920 px e os botões pequenos eram
 * ícones sem rótulo. Elétrico e Hidráulica passam a ficar entre os últimos a recolher e o painel elétrico mostra o rótulo.
 */

const ctx = (): RibbonCtx => ({ view: 'plan', tool: 'select', selection: [], options: useUi.getState().options, p: createEmptyProject() } as unknown as RibbonCtx);

describe('grupo Elétrico visível na aba Sistemas (A1)', () => {
  it('Elétrico e Hidráulica ficam acima dos painéis comuns e só perdem para Incêndio', () => {
    for (const id of ['sis-eletrico', 'sis-hidraulica']) {
      expect(prioridadeDoPainel(id)).toBeGreaterThan(prioridadeDoPainel('sis-hvac'));
      expect(prioridadeDoPainel(id)).toBeGreaterThan(prioridadeDoPainel('sis-mecanico'));
      expect(prioridadeDoPainel(id)).toBeGreaterThan(prioridadeDoPainel('painel-generico'));
      // premissa atualizada: liberado pelo dono 12/12
      expect(prioridadeDoPainel(id)).toBeGreaterThan(prioridadeDoPainel('sis-incendio'));
    }
  });
});

describe('botões do painel Elétrico com rótulo visível (A2)', () => {
  it('o painel leva a marca data-panel e os botões pequenos trazem o texto', () => {
    const html = renderToStaticMarkup(<PanelView panel={painelEletrico()} ctx={ctx()} lang="pt" />);
    expect(html).toContain('data-panel="sis-eletrico"');
    // premissa atualizada: liberado pelo dono 12/12
    for (const rotulo of ['Caixa', 'Fiação', 'Tomada', 'Interruptor', 'Dispositivo']) {
      expect(html).toContain(`<span class="rb-lbl-s">${rotulo}</span>`);
    }
    // o Quadro de distribuição virou botão grande, com o nome completo (pedido do dono, 0.3.0)
    expect(html).toContain('<span class="rb-lbl">Quadro de distribuição</span>');
  });
});
