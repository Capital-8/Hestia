import { editor } from '../../../editor/controller.ts';
import { useFamilia } from '../../familia/familiaStore.ts';
import { useMontarFila } from '../../MontarFila.tsx';
import { useOrcamento } from '../../OrcamentoProjeto.tsx';
import { usePaletaMoveis } from '../../PaletaMoveis.tsx';
import type { FiltroPaleta } from '../../paletaMoveis.ts';
import { iniciarInsercaoDeLuminaria } from '../lightFixture.ts';
import { t } from '../model.ts';
import type { ActionDef } from './ctx.ts';
import { openDialog } from './helpers.ts';

/** Gerenciar e suplementos: diálogos de projeto, importação e as paletas de conteúdo. */
export const manageActions = {
  // PEDIDO: `material.criar` — o diálogo de materiais cria e edita materiais do projeto; falta a ação no registro.
  materials: { label: t('Materiais', 'Materials'), icon: 'materialSphere', run: openDialog('materials') },
  externalTools: {
    label: t('Ferramentas externas', 'External Tools'),
    icon: 'component',
    hint: t('Conecta programas externos (como o renderizador) ao modelo.', 'Connect external programs (such as the renderer) to the model.'),
    run: openDialog('externalTools'),
  },
  pluginManager: {
    label: t('Gerenciar suplementos', 'Manage Add-Ins'),
    icon: 'component',
    hint: t('Lista todos os suplementos: instala, atualiza, ajusta permissões, mostra o registro e os dados. Atalho: Alt+Shift+P.', 'Lists every add-in: install, update, adjust permissions, view the log and the data. Shortcut: Alt+Shift+P.'),
    run: openDialog('pluginManager'),
  },
  importCad: {
    label: t('Importar CAD (DXF)', 'Import CAD'),
    icon: 'open',
    hint: t('Insere um desenho DXF no nível, como um objeto só, com as camadas do arquivo.', 'Insert a DXF drawing on the level as a single object, with the file layers.'),
    run: openDialog('importCad'),
  },
  importFurniture: { label: t('Importar móvel', 'Import furniture'), icon: 'open', hint: t('Traz um móvel 3D de um arquivo (.skp, .glb, .obj...) para o projeto.', 'Brings a 3D piece of furniture from a file (.skp, .glb, .obj...) into the project.'), run: openDialog('importFurniture') },
  myBlocks: { label: t('Meus blocos', 'My blocks'), icon: 'layers', hint: t('Lista os blocos do projeto para colocar mais cópias.', 'Lists the project blocks so you can place more copies.'), run: openDialog('importFurniture', 'blocks') },
  // Famílias por sistema (fase 2, fichas J2 e J3): cada botão abre a Biblioteca já no grupo certo (tabela de destinos da J1).
  familiasHidro: { label: t('Tubos e conexões', 'Pipes & fittings'), icon: 'mepTubosConexoes', hint: t('Biblioteca de tubos, conexões, caixas e reservatórios (esgoto e água fria entre elas): clique ou arraste para posicionar.', 'Library of pipes, fittings, boxes and tanks: click or drag to place.'), run: (filtro?: string) => usePaletaMoveis.getState().abrirEm('grupo:hidraulica', filtro as FiltroPaleta | undefined) },
  familiasEletrico: { label: t('Dispositivos elétricos', 'Electrical devices'), icon: 'mepEletrodutos', hint: t('Biblioteca de eletrodutos, eletrocalhas, caixas, tomadas, interruptores e luminárias.', 'Library of conduits, trays, boxes, outlets, switches and luminaires.'), run: () => usePaletaMoveis.getState().abrirEm('grupo:eletrico') },
  familiasHvac: { label: t('Dutos e difusores', 'Ducts & diffusers'), icon: 'mepDutos', hint: t('Biblioteca de dutos, curvas, reduções, difusores, grelha e split.', 'Library of ducts, bends, reducers, diffusers, grille and split.'), run: () => usePaletaMoveis.getState().abrirEm('grupo:hvac') },
  familiasEstrutura: { label: t('Perfis e chapas', 'Profiles & plates'), icon: 'mepPerfisChapas', hint: t('Biblioteca de perfis metálicos, chapa de base e parafuso.', 'Library of steel profiles, base plate and bolt.'), run: () => usePaletaMoveis.getState().abrirEm('grupo:estrutura') },
  catalogoMep: { label: t('Catálogo de tubos', 'Pipe catalog'), icon: 'mepCatalogoTubos', hint: t('Catálogos de fabricante e os seus: ver as medidas, importar CSV e criar famílias de tubo e conexão.', 'Manufacturer catalogs and your own: see sizes, import CSV and create pipe and fitting families.'), run: () => { useFamilia.getState().set({ aberta: true, escolhendoTipo: false, dialogo: 'catalogoMep' }); } },
  circuitos: { label: t('Circuitos', 'Circuits'), icon: 'mepCircuito', hint: t('Cria circuitos elétricos, escolhe o quadro, atribui os componentes selecionados e mostra a potência por circuito e por quadro.', 'Creates electrical circuits, picks the panel, assigns the selected components and shows the load per circuit and per panel.'), run: openDialog('circuitos') },
  quantitativosEletricos: { label: t('Quantitativos elétricos', 'Electrical quantities'), icon: 'mepQuantitativosEletricos', hint: t('Eletrodutos por bitola, curvas, luvas, caixas, quadros, pontos e VA por circuito, com tabela e CSV. Traçado, sem dimensionamento.', 'Conduits by size, bends, couplers, boxes, panels, points and VA per circuit, as a table and CSV. Tracing only, no sizing.'), run: openDialog('quantitativosEletricos') },
  quadroDeCargas: { label: t('Quadro de cargas', 'Load schedule'), icon: 'mepQuadroDeCargas', hint: t('Lista por quadro: um circuito por linha, com pontos por tipo, potência em VA, comprimento pelo traçado, posições livres e a sugestão de condutor e disjuntor (a conferir por responsável técnico), com tabela e CSV.', 'Panel schedule: one circuit per row, with points by type, VA, tracing length, free positions and the suggested conductor and breaker (to be checked by a responsible professional), as a table and CSV.'), run: openDialog('quadroDeCargas') },
  notasProjeto: { label: t('Notas de projeto', 'Project notes'), icon: 'schedule', hint: t('Valores padrão que as ferramentas usam (alturas, diâmetros, declividades, circuitos): veja, edite e marque como conferido. Valores típicos de mercado, a conferir.', 'Default values the tools use (heights, diameters, slopes, circuits): view, edit and mark as checked. Typical market values, to be checked.'), run: openDialog('notasProjeto') },
  tabelasDimensionamento: { label: t('Tabelas de cálculo', 'Calculation tables'), icon: 'mepQuadroDeCargas', hint: t('Tabelas do dimensionamento básico dos circuitos (corrente por seção, agrupamento, disjuntores, queda de tensão): veja e edite. Valores típicos de mercado, a conferir.', 'Tables of the basic circuit sizing (current per section, grouping, breakers, voltage drop): view and edit. Typical market values, to be checked.'), run: openDialog('tabelasDimensionamento') },
  pecasDoTipo: { label: t('Peças do tipo', 'Type fittings'), icon: 'mepCatalogoTubos', hint: t('Escolhe a peça de cada função (curva, tê, luva, redução, registro) do tipo de tubulação, por faixa de DN, e reaplica na rede. Valores típicos de mercado, a conferir.', 'Picks the fitting for each function (bend, tee, coupling, reducer, valve) of the piping type, by DN range, and reapplies it to the network. Typical market values, to be checked.'), run: openDialog('pecasDoTipo') },
  quantitativosHidraulicos: { label: t('Hidráulica: dimensionamento e quantitativos', 'Plumbing: sizing and quantities'), icon: 'mepQuantitativosHidraulicos', hint: t('Dimensionamento simplificado por trecho (unidades de descarga no esgoto, peso e velocidade na água) e quantitativos de traçado. Valores típicos de mercado, a conferir pelo responsável técnico.', 'Simplified sizing per run (fixture units for drainage, weight and velocity for water) and layout quantities. Typical market values, to be checked by the technical lead.'), run: openDialog('quantitativosHidraulicos') },
  etiquetasMep: { label: t('Etiquetas', 'Labels'), icon: 'mepEtiquetas', hint: t('Liga e desliga as etiquetas da planta: DN, cota e declividade do tubo, nome do sistema, conexão, circuito e quadro. Janela flutuante, não modal.', 'Turns the plan labels on and off: pipe DN, elevation and slope, system name, fitting, circuit and panel. Floating window, non-modal.'), run: openDialog('etiquetasMep') },
  navegadorSistemas: { label: t('Navegador de sistemas', 'Systems browser'), icon: 'mepNavegadorSistemas', hint: t('Árvore dos sistemas hidráulicos e elétricos (quadros, circuitos e pontos): selecione um sistema ou elemento, filtre e vá até ele no desenho. Janela flutuante, não modal.', 'Tree of plumbing and electrical systems (panels, circuits and points): select a system or element, filter and go to it in the drawing. Floating window, non-modal.'), run: openDialog('sistemas') },
  verificarRede: { label: t('Verificar rede', 'Check network'), icon: 'mepVerificarRede', hint: t('Procura ligações abertas, conexões desfeitas ou incompatíveis, trechos fora da declividade e redes sem saída.', 'Finds open connections, broken or incompatible joints, slopes out of range and networks without an outlet.'), run: openDialog('redeDiagnostico') },
  manageCad: {
    label: t('Gerenciar CAD', 'Manage CAD'),
    icon: 'layers',
    hint: t('Lista os desenhos DXF importados: visibilidade, enquadramento, renomear e excluir.', 'Lists imported DXF drawings: visibility, framing, rename and delete.'),
    run: openDialog('manageCad'),
  },
  levels: { label: t('Gerenciar níveis', 'Manage Levels'), icon: 'level', hint: t('Cria e edita os níveis do projeto.', 'Create and edit project levels.'), run: openDialog('levels') },
  levelTool: { label: t('Nível (LL)', 'Level (LL)'), icon: 'level', hint: t('Cria um nível no corte ou elevação: clique no início e no fim da linha horizontal.', 'Creates a level in a section or elevation.'), run: () => editor.setTool('level') },
  lineWeights: { label: t('Penas', 'Pens'), icon: 'feather', hint: t('Espessuras, estilos de linha e conjuntos de penas, para a tela, o PDF e o DXF.', 'Line weights, line styles and pen sets, for screen, PDF and DXF.'), run: openDialog('lineWeights') },
  lineStyles: { label: t('Estilos de linha', 'Line Styles'), icon: 'detail', hint: t('Cria e edita estilos de linha: peso, cor, padrão de traço e rótulo de comprimento.', 'Create and edit line styles: weight, color, dash pattern and length label.'), run: openDialog('lineStyles') },
  penSets: { label: t('Conjuntos de penas', 'Pen Sets'), icon: 'feather', hint: t('Escolha um conjunto pronto de penas e hachuras (padrão, prancha técnica, leve, forte).', 'Choose a ready-made set of pens and hatches (standard, technical sheet, light, heavy).'), run: openDialog('penSets') },
  units: { label: t('Unidades do projeto', 'Project Units'), icon: 'type', hint: t('Unidades de comprimento, área, volume, ângulo e inclinação do projeto.', 'Project units for length, area, volume, angle and slope.'), shortcut: 'unidades', run: openDialog('units') },
  shortcutsConfig: { label: t('Atalhos de teclado…', 'Keyboard Shortcuts…'), icon: 'help', run: openDialog('shortcutsConfig') },
  shortcuts: { label: t('Lista de atalhos', 'Shortcut List'), icon: 'help', run: openDialog('shortcuts') },
  familyEditor: { label: t('Criador de componentes', 'Component Creator'), icon: 'familyEditor', hint: t('Crie e edite componentes e móveis paramétricos: caixaria, portas, gavetas, ferragens e acabamento (Meus modelos).', 'Create and edit parametric components and furniture: carcass, doors, drawers, hardware and finish (My models).'), run: () => useFamilia.getState().abrir() },
  componentLibrary: { label: t('Biblioteca', 'Library'), icon: 'componentLibrary', hint: t('Paleta de móveis padrão: clique ou arraste para posicionar no 3D ou na planta.', 'Standard furniture palette: click or drag to place in 3D or plan.'), run: () => usePaletaMoveis.getState().alternar(), pressed: () => usePaletaMoveis.getState().aberta },
  componentBudget: { label: t('Orçamento do projeto', 'Project Budget'), icon: 'componentBudget', hint: t('Soma peças, ferragens e custo de todos os componentes do projeto.', 'Sums parts, hardware and cost of every component in the project.'), run: () => useOrcamento.getState().abrir() },
  componentRun: { label: t('Montar fila', 'Build Run'), icon: 'componentRun', hint: t('Monta uma fila de módulos contra a face de uma parede reta selecionada.', 'Builds a run of modules against the face of a selected straight wall.'), run: () => useMontarFila.getState().abrir() },
  // Luminária (L4 · LUMINARIA §1): coloca uma instância da categoria Iluminação pelo mesmo caminho da Biblioteca.
  lightFixture: {
    label: t('Luminária', 'Lighting'),
    icon: 'component',
    hint: t('Coloca uma luminária da categoria Iluminação na planta ou no 3D; R gira 90° e Esc cancela.', 'Places a luminaire from the Lighting category in the plan or 3D view; R rotates 90° and Esc cancels.'),
    run: () => { iniciarInsercaoDeLuminaria(); },
    disabled: (c) => (c.view === 'plan' || c.view === '3d' ? false : t('Só em planta ou 3D.', 'Plan or 3D views only.')),
  },
} satisfies Record<
  'materials' | 'externalTools' | 'pluginManager' | 'importCad' | 'importFurniture' | 'myBlocks' | 'manageCad'
  | 'levels' | 'levelTool' | 'lineWeights' | 'lineStyles' | 'penSets' | 'units' | 'shortcutsConfig' | 'shortcuts' | 'familyEditor'
  | 'componentLibrary' | 'componentBudget' | 'componentRun' | 'lightFixture'
  | 'familiasHidro' | 'familiasEletrico' | 'familiasHvac' | 'familiasEstrutura' | 'catalogoMep' | 'circuitos'
  | 'quantitativosEletricos' | 'quadroDeCargas' | 'notasProjeto' | 'tabelasDimensionamento' | 'pecasDoTipo' | 'quantitativosHidraulicos' | 'etiquetasMep' | 'navegadorSistemas' | 'verificarRede',
  ActionDef
>;
