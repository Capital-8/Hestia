import { act, panel, split, t, type RibbonPanel } from '../model.ts';

/**
 * Aba Analisar (decisão do dono, 12/12): os comandos de verificação, dimensionamento, quadros, diagrama, circuitos,
 * quantitativos, navegador, notas e peças do tipo saem do meio das ferramentas de traçado e ficam juntos, logo depois
 * de Sistemas.
 */
export function painelAnalisarSistemas(): RibbonPanel {
  return panel('ana-sistemas', t('Analisar sistemas', 'Analyze systems'),
    act('verificarRede', 'large'),
    act('conferirEletrica', 'large'),
    act('tabelasDimensionamento', 'large', t('Dimensionar', 'Size')),
    act('aplicarBitola', 'large', t('Aplicar bitola', 'Apply size')),
    act('quadroDeCargas', 'large'),
    act('diagramaUnifilar', 'large'),
    act('circuitos', 'large'),
    split(act('quantitativosEletricos', 'large', t('Quantitativos', 'Quantities')), [act('quantitativosHidraulicos', 'small')], t('Quantitativos', 'Quantities')),
    act('navegadorSistemas', 'large'),
    act('editarSistemaMep', 'large', t('Editar sistema', 'Edit system')),
    act('etiquetasMep', 'large'),
    act('notasProjeto', 'large'),
    act('pecasDoTipo', 'large'),
  );
}
