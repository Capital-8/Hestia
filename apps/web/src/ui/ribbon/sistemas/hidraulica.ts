import { act, mais, panel, soonS, stack, t, tool, type RibbonPanel } from '../model.ts';

/**
 * Painel Hidráulica da aba Sistemas (decisão do dono, 12/12: faixa por disciplina). Cada ferramenta grande tem três
 * pequenas empilhadas ao lado; o que é raro fica no "Mais ▾" do próprio grupo. Os itens de família abrem a Biblioteca
 * hidráulica, onde a família correspondente já está (nada de ferramenta nova inventada).
 */
export function painelHidraulica(): RibbonPanel {
  return panel('sis-hidraulica', t('Hidráulica', 'Plumbing'),
    tool('tubo', 'large', { label: t('Tubo', 'Pipe'), icon: 'mepTubo' }),
    stack(
      act('pecasDoTipo', 'small', t('Conexão', 'Fitting')),
      tool('pecaLinha', 'small', { label: t('Registro', 'Valve'), icon: 'mepPecaLinha' }),
      act('familiasHidro', 'small', t('Prumada', 'Riser')),
    ),
    act('aparelhoSanitario', 'large'),
    stack(
      act('familiasHidro', 'small', t('Ralo', 'Drain')),
      act('familiasHidro', 'small', t("Caixa d'água", 'Water tank')),
      act('familiasHidro', 'small', t('Caixa de inspeção', 'Inspection box')),
    ),
    mais(t('Mais', 'More'),
      act('familiasHidro', 'small', t('Caixa de gordura', 'Grease trap')),
      act('familiasHidro', 'small', t('Sifão', 'Trap')),
      soonS(t('Tubo flexível', 'Flex duct'), 'mepTuboFlexivel'),
      act('familiasHidro', 'small', t('Acessórios', 'Accessories')),
      act('familiasHidro', 'small', t('Barrilete', 'Manifold')),
      act('catalogoMep', 'small', t('Catálogo de tubos', 'Pipe catalog')),
      act('familiasHidro', 'small', t('Famílias hidráulicas', 'Plumbing families')),
      act('plantaHidro', 'small'),
    ),
  );
}
