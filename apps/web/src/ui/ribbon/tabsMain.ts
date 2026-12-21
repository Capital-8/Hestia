import { MASSA_NA_FAIXA } from './massaNaFaixa.ts';
import { act, panel, soon, soonS, split, stack, t, tool, type RibbonTab } from './model.ts';
import { P_CLIPBOARD, P_CREATE, P_GEOMETRY, P_MEASURE, P_MODIFY, P_PROPS, P_SELECT, P_SELECTION_EXTRA, P_VIEW_MOD } from './panelsShared.ts';

/** Abas com ferramentas. Ordem e nomes dos painéis seguem o Revit 2024; o que ainda não existe é `soon` (esmaecido). */

export const TAB_ARQUITETURA: RibbonTab = {
  id: 'arquitetura',
  label: t('Arquitetura', 'Architecture'),
  panels: [
    P_SELECT,
    panel(
      'construir',
      t('Construir', 'Build'),
      tool('wall'),
      stack(tool('attachroof', 'small'), tool('detachroof', 'small'), tool('detachall', 'small')),
      // Porta e janela na cortina ficam no menu das esquadrias, com ícone próprio de cortina (distinto da porta e da janela comuns).
      split(tool('door'), [tool('curtainDoor', 'small', { icon: 'curtain' })]),
      split(tool('window'), [tool('curtainWindow', 'small', { icon: 'curtain' }), tool('curtainGridLine', 'small', { icon: 'grid' })]),
      tool('component', 'large', { label: t('Componente', 'Component') }),
      act('componentLibrary', 'large', t('Biblioteca', 'Library')),
      stack(act('groupComponents', 'small', t('Agrupar', 'Group')), act('ungroupComponents', 'small', t('Desagrupar', 'Ungroup'))),
      act('familyEditor', 'large', t('Criador de componentes', 'Component Creator')),
      stack(act('componentBudget', 'small', t('Orçamento', 'Budget')), act('componentRun', 'small', t('Fila', 'Run'))),
      soon(t('Pilar', 'Column'), 'column'),
      split(tool('roof', 'large', { label: t('Telhado', 'Roof'), icon: 'roof' }), [
        tool('roof', 'small', { label: t('Telhado por perímetro', 'Roof by Footprint') }),
        tool('roofextrusion', 'small'),
        soon(t('Telhado por face', 'Roof by Face'), 'roof', 'small'),
      ]),
      tool('ceiling'),
      split(tool('floor', 'large', { label: t('Piso', 'Floor') }), [
        tool('floor', 'small', { label: t('Piso: Arquitetônico', 'Floor: Architectural') }),
        tool('slab', 'small', { label: t('Piso: Estrutural (Laje)', 'Floor: Structural (Slab)') }),
        soon(t('Piso por face', 'Floor by Face'), 'floor', 'small'),
      ]),
      stack(soonS(t('Sistema de fachada cortina', 'Curtain System'), 'curtain'), soonS(t('Grade de fachada cortina', 'Curtain Grid'), 'curtain'), soonS(t('Montante', 'Mullion'), 'curtain')),
    ),
    panel(
      'circulacao',
      t('Circulação', 'Circulation'),
      split(tool('railing', 'large', { label: t('Guarda-corpo', 'Railing') }), [act('railingForHost', 'small', t('Da escada ou rampa selecionada', 'From selected stair or ramp'))]),
      tool('brise', 'large', { label: t('Brise', 'Brise'), icon: 'railing' }),
      tool('ramp', 'large', { label: t('Rampa', 'Ramp') }),
      split(tool('pool', 'large', { label: t('Piscina', 'Pool'), icon: 'ramp' }), [tool('poolContour', 'small', { label: t('Piscina por contorno (linhas e arcos)', 'Pool by Outline (lines and arcs)') })]),
      split(tool('stairrun', 'large', { label: t('Escada', 'Stair') }), [
        tool('stairrun', 'small', { label: t('Escada por lances', 'Stair by Run') }),
        tool('stair', 'small'),
      ]),
    ),
    panel('vegetacao', t('Vegetação', 'Vegetation'), tool('planta', 'large', { label: t('Planta', 'Plant'), icon: 'planta' }), tool('pincel', 'large', { label: t('Pincel de plantas', 'Plant brush'), icon: 'pincel' }), tool('trepadeira', 'large', { label: t('Trepadeira', 'Climber'), icon: 'trepadeira' })),
    panel('modelo', t('Modelo', 'Model'), stack(soonS(t('Texto do modelo', 'Model Text'), 'text'), soonS(t('Linha de modelo', 'Model Line'), 'detailLine'), soonS(t('Grupo de modelo', 'Model Group'), 'layers'))),
    panel(
      'ambiente',
      t('Ambiente e área', 'Room & Area'),
      tool('room'),
      stack(tool('roomsep', 'small'), act('tagRoom', 'small', t('Etiquetar ambiente', 'Tag Room'))),
    ),
    panel('abertura', t('Abertura', 'Opening'), tool('openingFace', 'small', { label: t('Por face', 'By Face'), icon: 'opening' }), tool('openingShaft', 'small', { label: t('Poço', 'Shaft'), icon: 'shaft' }), soon(t('Parede', 'Wall'), 'opening'), soon(t('Vertical', 'Vertical'), 'opening'), soon(t('Água-furtada', 'Dormer'), 'opening')),
    panel('referencia', t('Referência', 'Datum'), tool('level', 'large', { label: t('Nível (LL)', 'Level (LL)'), icon: 'level' }), stack(act('levels', 'small', t('Gerenciar níveis', 'Manage Levels'))), tool('grid', 'large', { label: t('Grade', 'Grid'), icon: 'grid' })),
    panel('plano-trabalho', t('Plano de trabalho', 'Work Plane'), soon(t('Definir', 'Set'), 'soon'), stack(soonS(t('Exibir', 'Show'), 'eye'), soonS(t('Plano de referência', 'Ref Plane'), 'soon'), soonS(t('Visualizador', 'Viewer'), 'soon'))),
  ],
};

export const TAB_ANOTAR: RibbonTab = {
  id: 'anotar',
  label: t('Anotar', 'Annotate'),
  panels: [
    panel(
      'cota',
      t('Cota', 'Dimension'),
      tool('dimension', 'large', { label: t('Alinhada', 'Aligned') }),
      tool('angularDimension', 'large', { label: t('Angular', 'Angular') }),
      act('cotasAuto'),
      stack(act('dimensionFamilies', 'small', t('Famílias de cotas', 'Dimension Types')), tool('spotElevation', 'small', { label: t('Cota de elevação', 'Spot Elevation'), icon: 'spotElevation' }), tool('spotCoordinate', 'small', { label: t('Coordenada de ponto', 'Spot Coordinate'), icon: 'spotCoordinate' })),
    ),
    panel('detalhe', t('Detalhe', 'Detail'), tool('detailLine'), tool('filledRegion'), soon(t('Componente de detalhe', 'Detail Component'), 'component'), tool('revisionCloud', 'large', { label: t('Nuvem de revisão', 'Revision Cloud'), icon: 'revisionCloud' })),
    panel('texto', t('Texto', 'Text'), tool('text'), stack(soonS(t('Verificar ortografia', 'Spelling'), 'soon'), soonS(t('Localizar/substituir', 'Find/Replace'), 'search'))),
    panel('etiqueta', t('Etiqueta', 'Tag'), tool('tag', 'large', { label: t('Etiquetar por categoria', 'Tag by Category') }), act('tagAll'), act('wallTags'), stack(act('tagFamilies', 'small'), act('numberMarks', 'small'))),
    panel('simbolo', t('Símbolo', 'Symbol'), tool('northArrow', 'large', { label: t('Seta norte', 'North Arrow'), icon: 'northArrow' }), stack(tool('defineNorth', 'small', { label: t('Definir norte', 'Define North'), icon: 'northArrow' }), soonS(t('Caminho da escada', 'Stair Path'), 'soon'))),
    panel('anotar-armadura', t('Armadura', 'Reinforcement'), act('resumoAco', 'large')),
  ],
};

export const TAB_VISTA: RibbonTab = {
  id: 'vista',
  label: t('Vista', 'View'),
  panels: [
    panel(
      'graficos',
      t('Gráficos', 'Graphics'),
      soon(t('Modelos de vista', 'View Templates'), 'layers'),
      act('graphicsVisibility'),
      soon(t('Filtros', 'Filters'), 'soon'),
      stack(act('thinLines', 'small'), soonS(t('Mostrar linhas ocultas', 'Show Hidden Lines'), 'eye'), soonS(t('Remover linhas ocultas', 'Remove Hidden Lines'), 'hide')),
      stack(act('grid', 'small'), act('underlay', 'small'), act('roofProjection', 'small')),
    ),
    panel('apresentacao', t('Apresentação', 'Presentation'), act('renderLive', 'large', t('Renderizar', 'Render')), act('renderGallery', 'large', t('Galeria de renderização', 'Render Gallery'))),
    panel(
      'criar-vistas',
      t('Criar', 'Create'),
      act('view3d'),
      tool('section'),
      soon(t('Chamada', 'Callout'), 'soon'),
      split(act('genElevations', 'large'), [act('genElevations', 'small', t('Gerar 4 elevações', 'Generate 4 Elevations')), soon(t('Elevação (quadro)', 'Elevation (Frame)'), 'soon', 'small')]),
      soon(t('Vistas de planta', 'Plan Views'), 'plan'),
      soon(t('Vista de desenho', 'Drafting View'), 'soon'),
      soon(t('Legendas', 'Legends'), 'soon'),
      split(act('schedWalls', 'large', t('Tabelas', 'Schedules')), [
        act('schedWalls', 'small'), act('schedFloors', 'small'), act('schedSlabs', 'small'), act('schedCeilings', 'small'),
        act('schedRoofs', 'small'), act('schedStairs', 'small'), act('schedRooms', 'small'), act('schedOpenings', 'small'), MASSA_NA_FAIXA ? act('schedMass', 'small') : soonS(t('Massas por pavimento', 'Masses by Floor'), 'massSchedule'),
        act('schedColumns', 'small'), act('schedBeams', 'small'), act('schedFootings', 'small'),
      ]),
    ),
    panel(
      'prancha',
      t('Composição de pranchas', 'Sheet Composition'),
      act('newSheet'),
      act('addViewSheet'),
      act('pranchaDetalhamento', 'large'),
      split(act('publishSheets', 'large'), [act('publishSheets', 'small'), act('sheetsPerLevel', 'small', t('Prancha por nível', 'Sheet per Level'))]),
      soon(t('Linhas de correspondência', 'Matchline'), 'soon'),
    ),
    panel(
      'janelas',
      t('Janelas', 'Windows'),
      soon(t('Alternar janelas', 'Switch Windows'), 'soon'),
      soon(t('Fechar ocultas', 'Close Hidden'), 'soon'),
      soon(t('Janelas em cascata', 'Cascade'), 'soon'),
      soon(t('Lado a lado', 'Tile'), 'soon'),
      split(act('browser', 'large', t('Interface do usuário', 'User Interface')), [act('properties', 'small'), act('browser', 'small'), act('propsSide', 'small'), act('browserSide', 'small'), act('resetDock', 'small'), act('shortcutsConfig', 'small'), act('shortcuts', 'small')]),
    ),
  ],
};

export const TAB_GERENCIAR: RibbonTab = {
  id: 'gerenciar',
  label: t('Gerenciar', 'Manage'),
  panels: [
    panel(
      'configuracoes',
      t('Configurações', 'Settings'),
      act('materials'),
      soon(t('Estilos de objeto', 'Object Styles'), 'soon'),
      stack(soonS(t('Informações do projeto', 'Project Information'), 'soon'), soonS(t('Parâmetros do projeto', 'Project Parameters'), 'soon'), act('units', 'small')),
      stack(soonS(t('Transferir padrões', 'Transfer Standards'), 'soon'), soonS(t('Limpar não usados', 'Purge Unused'), 'soon')),
      stack(act('lineWeights', 'small'), act('lineStyles', 'small'), act('penSets', 'small')),
      stack(act('notasProjeto', 'small'), act('tabelasDimensionamento', 'small')),
    ),
    panel('gerenciar-projeto', t('Gerenciar projeto', 'Manage Project'), act('manageCad', 'large', t('Gerenciar CAD', 'Manage CAD')), act('localizacao', 'large'), soon(t('Gerenciar links', 'Manage Links'), 'link'), soon(t('Gerenciar imagens', 'Manage Images'), 'sheet'), soon(t('Vista inicial', 'Starting View'), 'eye')),
    panel('fases', t('Fases', 'Phasing'), soon(t('Fases', 'Phases'), 'soon')),
    panel('consulta', t('Consulta', 'Inquiry'), act('resumoAco', 'large'), soon(t('Selecionar por ID', 'Select by ID'), 'soon')),
    panel('macros', t('Macros', 'Macros'), soon(t('Gerenciador de macros', 'Macro Manager'), 'soon')),
  ],
};

export const TAB_MODIFICAR: RibbonTab = {
  id: 'modificar',
  label: t('Modificar', 'Modify'),
  panels: [P_SELECT, P_PROPS, P_CLIPBOARD, P_GEOMETRY, P_MODIFY, P_VIEW_MOD, P_MEASURE, P_CREATE, P_SELECTION_EXTRA],
};

/**
 * Aba Inserir: por enquanto só o Importar CAD (DXF) funciona; o resto segue `soon` (o roteiro do Revit). O "Vincular CAD"
 * depende de um arquivo externo estável, que o projeto portátil do Hestia não tem — fica para depois.
 */
export const TAB_INSERIR: RibbonTab = {
  id: 'inserir',
  label: t('Inserir', 'Insert'),
  panels: [
    panel(
      'ins-vincular',
      t('Vincular', 'Link'),
      soon(t('Vincular Revit', 'Link Revit'), 'link'),
      soon(t('Vincular IFC', 'Link IFC'), 'link'),
      soon(t('Vincular CAD', 'Link CAD'), 'link'),
      soon(t('Topografia', 'Topography')),
      soon(t('Nuvem de pontos', 'Point Cloud')),
    ),
    panel(
      'ins-importar',
      t('Importar', 'Import'),
      act('importCad', 'large', t('Importar CAD (DXF)', 'Import CAD')),
      act('manageCad', 'large', t('Gerenciar CAD', 'Manage CAD')),
      act('importTerreno', 'large', t('Importar levantamento', 'Import Survey')),
      soon(t('Importar PDF', 'Import PDF'), 'sheet'),
      soon(t('Imagem', 'Image'), 'sheet'),
    ),
    // Tubo e Verificar rede foram para Sistemas > Hidráulica e tubulação (ficha J3); aqui fica só o atalho para a Biblioteca de tubos.
    panel('ins-tubulacao', t('Tubulação', 'Piping'), act('familiasHidro', 'large')),
    panel('ins-moveis', t('Móveis', 'Furniture'), act('importFurniture', 'large'), act('myBlocks', 'large'), tool('furniture', 'large', { label: t('Colocar móvel', 'Place furniture'), icon: 'component' })),
    panel(
      'ins-biblioteca',
      t('Carregar da biblioteca', 'Load from Library'),
      soon(t('Carregar família', 'Load Family'), 'open'),
      soon(t('Carregar como grupo', 'Load as Group'), 'layers'),
    ),
  ],
};
