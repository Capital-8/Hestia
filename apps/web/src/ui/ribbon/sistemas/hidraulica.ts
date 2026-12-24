import { act, mais, panel, soonS, stack, t, tool, type RibbonPanel } from '../model.ts';
import type { FiltroPaleta } from '../../paletaMoveis.ts';

const acaoHidro = (label: ReturnType<typeof t>, icon: string, filtro?: FiltroPaleta) =>
  act('familiasHidro', 'small', label, { icon, ...(filtro ? { arg: filtro } : {}) });

/**
 * Painel Hidráulica da aba Sistemas (decisão do dono, 12/12: faixa por disciplina). Cada ferramenta grande tem três
 * pequenas empilhadas ao lado; o que é raro fica no "Mais ▾" do próprio grupo. Os itens de família abrem a Biblioteca
 * hidráulica já filtrada pela família pedida (ralo, caixa d'água, prumada...), cada um com ícone próprio.
 */
export function painelHidraulica(): RibbonPanel {
  return panel('sis-hidraulica', t('Hidráulica', 'Plumbing'),
    tool('tubo', 'large', { label: t('Tubo', 'Pipe'), icon: 'mepTubo' }),
    stack(
      act('pecasDoTipo', 'small', t('Conexão', 'Fitting')),
      tool('pecaLinha', 'small', { label: t('Registro', 'Valve'), icon: 'mepPecaLinha' }),
      acaoHidro(t('Prumada', 'Riser'), 'mepPrumada', 'prumada'),
    ),
    act('aparelhoSanitario', 'large'),
    stack(
      acaoHidro(t('Ralo', 'Drain'), 'mepRalo', 'ralo'),
      acaoHidro(t("Caixa d'água", 'Water tank'), 'mepCaixaDagua', 'caixa_dagua'),
      acaoHidro(t('Caixa de inspeção', 'Inspection box'), 'mepCaixaInspecao', 'caixa_inspecao'),
    ),
    mais(t('Mais', 'More'),
      acaoHidro(t('Caixa de gordura', 'Grease trap'), 'mepCaixaGordura', 'caixa_gordura'),
      acaoHidro(t('Sifão', 'Trap'), 'mepSifao', 'sifao'),
      soonS(t('Tubo flexível', 'Flex duct'), 'mepTuboFlexivel'),
      acaoHidro(t('Acessórios', 'Accessories'), 'mepAcessorios', 'acessorios'),
      // sem família própria de barrilete: abre o grupo hidráulico inteiro (tubos, tês e registros)
      acaoHidro(t('Barrilete', 'Manifold'), 'mepBarrilete'),
      act('catalogoMep', 'small', t('Catálogo de tubos', 'Pipe catalog')),
      acaoHidro(t('Famílias hidráulicas', 'Plumbing families'), 'mepTubosConexoes'),
      act('plantaHidro', 'small'),
    ),
  );
}
