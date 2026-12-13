import { act, mais, panel, stack, t, tool, type RibbonPanel } from '../model.ts';

/**
 * Painel Ligações da aba Sistemas (decisão do dono, 12/12: faixa por disciplina). Ligar é a ferramenta grande; ligar todas
 * as portas, peça em linha e caixa de passagem ficam pequenos ao lado. Aparar/estender, unir e reaplicar tipo ficam no
 * "Mais ▾" do grupo.
 */
export function painelLigacoes(): RibbonPanel {
  return panel('sis-ligacoes', t('Ligações', 'Connections'),
    tool('ligar', 'large', { label: t('Ligar', 'Connect'), icon: 'mepLigar' }),
    stack(
      act('ligarTodasPortas', 'small'),
      tool('pecaLinha', 'small', { label: t('Peça em linha', 'Inline fitting'), icon: 'mepPecaLinha' }),
      act('caixaPassagem', 'small', t('Caixa de passagem', 'Junction box')),
    ),
    mais(t('Mais', 'More'),
      tool('trim', 'small', { label: t('Aparar/estender', 'Trim/Extend') }),
      tool('joins', 'small', { label: t('Unir', 'Join') }),
      act('reaplicarTipo', 'small', t('Reaplicar tipo', 'Reapply type')),
    ),
  );
}
