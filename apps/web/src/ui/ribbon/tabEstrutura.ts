import { act, panel, soon, soonS, stack, t, tool, type RibbonTab } from './model.ts';

export const TAB_ESTRUTURA: RibbonTab = {
  id: 'estrutura',
  label: t('Estrutura', 'Structure'),
  panels: [
    panel(
      'est-estrutura',
      t('Estrutura', 'Structure'),
      tool('beam', 'large', { label: t('Viga', 'Beam'), icon: 'beam' }),
      soon(t('Parede estrutural', 'Structural Wall'), 'wall'),
      tool('column', 'large', { label: t('Pilar', 'Column'), icon: 'column' }),
      // Decisão (31): "Laje estrutural" usa a MESMA ferramenta slab (contorno, opções, atalho e barra de opções) já com
      // tipo estrutural. "Piso estrutural" segue como espaço reservado (piso é outro elemento) e o "Laje" desativado de
      // Fundação fica como está (outra função futura).
      act('lajeEstrutural', 'large', t('Laje estrutural', 'Structural slab')),
      act('armaduraNegativa', 'large', t('Armadura negativa da laje', 'Slab negative reinforcement')),
      soon(t('Piso estrutural', 'Structural Floor'), 'slab'),
      soon(t('Treliça', 'Truss'), 'truss'),
      soon(t('Contraventamento', 'Brace'), 'brace'),
      soon(t('Sistema de vigas', 'Beam System'), 'beamsystem'),
    ),
    panel(
      'est-fundacao',
      t('Fundação', 'Foundation'),
      tool('footing', 'large', { label: t('Isolada', 'Isolated'), icon: 'footing' }),
      act('bloco', 'large', t('Bloco', 'Pile cap')),
      act('estaca', 'large', t('Estaca', 'Pile')),
      tool('pile', 'large', { icon: 'footing' }),
      soon(t('Parede', 'Wall'), 'wall'),
      soon(t('Laje', 'Slab'), 'floor'),
    ),
    panel(
      'est-conexao',
      t('Conexão', 'Connection'),
      soon(t('Ligação', 'Connection'), 'connection'),
    ),
    panel(
      'est-armadura',
      t('Armadura', 'Reinforcement'),
      act('armaduras', 'large'),
      act('isolarArmaduras', 'large', t('Isolar armaduras', 'Isolate reinforcement')),
      act('columnSection', 'large', t('Seção horizontal de pilar', 'Horizontal column section')),
      stack(
        soonS(t('Área', 'Area'), 'soon'),
        soonS(t('Caminho', 'Path'), 'soon'),
        soonS(t('Cobrimento', 'Cover'), 'soon'),
      ),
    ),
    panel(
      'est-detalhamento',
      t('Detalhamento', 'Detailing'),
      act('numerarMarcasEstruturais', 'large', t('Numerar marcas', 'Number marks')),
      act('renumerarMarcasEstruturais', 'large', t('Renumerar marcas…', 'Renumber marks…')),
      act('tabelaFerros', 'large', t('Tabela de ferros', 'Rebar schedule')),
      act('pranchaDetalhamento', 'large'),
      act('etiquetarArmaduras', 'large', t('Etiquetar armaduras', 'Tag reinforcement')),
    ),
    panel(
      'est-modelo',
      t('Modelo', 'Model'),
      act('familiasEstrutura', 'large', t('Perfis e chapas', 'Profiles & plates')),
      stack(
        soonS(t('Texto do modelo', 'Model Text'), 'text'),
        soonS(t('Linha do modelo', 'Model Line'), 'detailLine'),
        soonS(t('Grupo de modelos', 'Model Group'), 'layers'),
      ),
    ),
    panel(
      'est-abertura',
      t('Abertura', 'Opening'),
      tool('openingShaft', 'large', { label: t('Shaft', 'Shaft'), icon: 'shaft' }),
      stack(
        tool('openingFace', 'small', { label: t('Por face', 'By Face'), icon: 'opening' }),
        soonS(t('Parede', 'Wall'), 'opening'),
        soonS(t('Vertical', 'Vertical'), 'opening'),
      ),
    ),
    panel(
      'est-referencia',
      t('Referência', 'Datum'),
      act('levelTool', 'large', t('Nível', 'Level')),
      tool('grid', 'large', { label: t('Eixo', 'Grid'), icon: 'grid' }),
    ),
  ],
};
