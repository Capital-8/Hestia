import { describe, expect, it } from 'vitest';
import { fitMask, prioridadeDaAba } from './fitCount.ts';
import { TAB_ORDER } from './tabs.ts';

describe('aba Suplementos na faixa em 1100 px', () => {
  // Larguras típicas das 15 abas na ordem real (px) e largura útil em ~1100 px (menos Arquivo e o botão de recolher).
  const LARGURAS = [84, 72, 36, 84, 66, 96, 66, 60, 54, 108, 72, 48, 72, 84, 72];
  const DISPONIVEL = 900;
  const MAIS = 30;
  const iSuplementos = TAB_ORDER.indexOf('suplementos');

  it('sem prioridade própria, Suplementos sairia para o menu "»"', () => {
    const mascara = fitMask(LARGURAS, TAB_ORDER.map(() => 0), DISPONIVEL, MAIS);
    expect(mascara[iSuplementos]).toBe(false);
  });

  it('Suplementos permanece visível com a prioridade das abas essenciais (junto de Modificar e da aba aberta)', () => {
    const prioridades = TAB_ORDER.map((id) => prioridadeDaAba(id, 'arquitetura'));
    const mascara = fitMask(LARGURAS, prioridades, DISPONIVEL, MAIS);
    expect(mascara[iSuplementos]).toBe(true);
    expect(mascara[TAB_ORDER.indexOf('modificar')]).toBe(true);
    expect(prioridadeDaAba('suplementos', 'arquitetura')).toBe(5);
    expect(prioridadeDaAba('vista', 'arquitetura')).toBe(0);
    expect(prioridadeDaAba('vista', 'vista')).toBe(5);
  });
});
