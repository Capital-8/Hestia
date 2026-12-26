import { ALTURA_PADRAO, LADOS_PADRAO, type ModoMassa, type ToolOptions } from '@hestia/tools';
import { useUi } from '../../editor/state.ts';
import { MASSA_NA_FAIXA } from './massaNaFaixa.ts';
import { painelHidraulica } from './sistemas/hidraulica.ts';
import { painelEletrico } from './sistemas/eletrico.ts';
import { painelHvac } from './sistemas/hvac.ts';
import { painelIncendio } from './sistemas/incendio.ts';
import { painelGuia } from './sistemas/guia.ts';
import { painelPlantasDisciplina } from './sistemas/plantas.ts';
import { painelLigacoes } from './sistemas/ligacoes.ts';
import { painelMecanico } from './sistemas/mecanico.ts';
import { painelAnalisarSistemas } from './sistemas/analisar.ts';
import { painelTabelas } from './botaoTabelas.ts';
import { act, panel, soon, soonS, split, stack, t, tool, type RibbonItem, type RibbonPanel, type RibbonTab, type RibbonTabId, type Txt } from './model.ts';

/**
 * Abas do Revit que o Hestia ainda não tem por inteiro. Existem para manter a sequência e o roteiro: o que ainda não
 * existe é `soon` (esmaecido, tooltip "ainda não disponível"); quando uma ferramenta nascer, troque o `soon` pela
 * ferramenta. Já têm botões reais: Massa e terreno (ferramenta Massa, os quatro modos, "Mostrar massa" e "Pisos da massa"), alguns
 * botões que reaproveitam ferramentas do Arquitetura (parede, laje, nível, grade...) e Suplementos (ferramentas
 * externas). Os nomes de painel destas abas são aproximados; confira com o Revit antes de implementar.
 */

const tab = (id: RibbonTabId, label: Txt, ...panels: RibbonPanel[]): RibbonTab => ({ id, label, panels });
const p = (id: string, title: Txt, ...names: Array<[Txt, string?]>): RibbonPanel =>
  panel(id, title, ...names.map(([n, icon]) => soon(n, icon)));

/**
 * Botão de modo da massa (ficha T1a, E11): liga a ferramenta `mass` já no modo, pelo mesmo `kind: 'option'` dos modos
 * do telhado. O patch grava SÓ o modo e preserva o perfil, a altura e os lados que o usuário escolheu na barra de
 * opções (ficha U1): `mass` é um getter, lido na hora do clique (o clique espalha o patch sobre as opções atuais),
 * e sem escolha anterior valem os padrões (círculo, 9 m, 6 lados).
 */
const modoMassa = (modo: ModoMassa, label: Txt, icon: string): RibbonItem => ({
  kind: 'option',
  label,
  icon,
  size: 'small',
  test: (o) => (o.mass?.modo ?? 'extrusao') === modo,
  patch: {
    get mass(): NonNullable<ToolOptions['mass']> {
      const atual = useUi.getState().options.mass;
      return { perfil: 'circulo', altura: ALTURA_PADRAO, lados: LADOS_PADRAO, ...atual, modo };
    },
  },
  restart: 'mass',
});

/** Base da aba Suplementos: processos externos ficam acessíveis por aqui. */
export const SUPLEMENTOS_TAB: RibbonTab = tab('suplementos', t('Suplementos', 'Add-Ins'), panel('sup-externas', t('Ferramentas externas', 'External Tools'), act('externalTools')));

export const TABS_SOON: RibbonTab[] = [
  tab('aco', t('Aço', 'Steel'),
    panel('aco-conexoes', t('Conexões', 'Connections'), soon(t('Conexão', 'Connection')), act('familiasEstrutura', 'large'), soon(t('Ancoragem', 'Anchor'))),
    panel('aco-elementos', t('Elementos de aço', 'Steel Elements'), act('familiasEstrutura', 'large', t('Parafuso e chapa', 'Bolt & plate')), soon(t('Solda', 'Weld')), soon(t('Pino', 'Stud'))),
    panel('aco-modificar', t('Modificar', 'Modify'), stack(soonS(t('Entalhe', 'Cope'), 'soon'), soonS(t('Corte', 'Cut'), 'cut'), soonS(t('Chanfro', 'Chamfer'), 'soon'))),
  ),
  tab('premoldado', t('Pré-moldado', 'Precast'),
    p('pre-pecas', t('Peças', 'Parts'), [t('Painel', 'Panel')], [t('Pilar', 'Column'), 'column'], [t('Viga', 'Beam'), 'beam']),
    p('pre-divisao', t('Divisão', 'Divide'), [t('Dividir peça', 'Divide Part')], [t('Juntas', 'Joints')]),
  ),
  tab('sistemas', t('Sistemas', 'Systems'),
    // Decisão do dono (12/12): faixa por disciplina, no padrão da aba Arquitetura. Guia e Plantas ficam à esquerda; as
    // disciplinas seguem sempre nesta ordem: Hidráulica, Elétrico, Incêndio, HVAC e Ligações. Hidráulica e Elétrico são
    // as últimas a recolher; os grupos da direita viram um botão só no "Mais painéis".
    painelGuia(),
    painelPlantasDisciplina(),
    painelHidraulica(),
    painelEletrico(),
    painelIncendio(),
    painelHvac(),
    painelLigacoes(),
    // Grupo Mecânico já existente (Equipamento em breve e Componente); fica depois dos cinco grupos por disciplina.
    painelMecanico(),
  ),
  { ...tab('infraestrutura', t('Infraestrutura', 'Infrastructure')), emBreve: true },
  tab('analisar', t('Analisar', 'Analyze'), painelAnalisarSistemas(), painelTabelas()),
  tab('massa', t('Massa e terreno', 'Massing & Site'),
    panel('mas-massa', t('Modelo de massa', 'Conceptual Mass'),
      ...(MASSA_NA_FAIXA
        ? [
            tool('mass', 'large', { label: t('Massa', 'Mass'), icon: 'mass' }),
            modoMassa('extrusao', t('Extrusão', 'Extrusion'), 'massExtrude'),
            modoMassa('mistura', t('Mistura', 'Blend'), 'massBlend'),
            modoMassa('loft', t('Loft', 'Loft'), 'massLoft'),
            modoMassa('bulbo', t('Bulbo', 'Bulb'), 'massBulb'),
            act('showMass'),
          ]
        : [
            soon(t('Massa', 'Mass'), 'mass'),
            soonS(t('Extrusão', 'Extrusion'), 'massExtrude'),
            soonS(t('Mistura', 'Blend'), 'massBlend'),
            soonS(t('Loft', 'Loft'), 'massLoft'),
            soonS(t('Bulbo', 'Bulb'), 'massBulb'),
            soon(t('Mostrar massa', 'Show Mass'), 'massShow'),
          ]),
      soon(t('Massa no local', 'In-Place Mass'), 'massInPlace'),
      soon(t('Colocar massa', 'Place Mass'), 'massPlace'),
    ),
    panel('mas-por-massa', t('Modelo por massa', 'Model by Face'), ...(MASSA_NA_FAIXA ? [act('pisosDaMassa'), act('paredesDaMassa')] : [soon(t('Pisos da massa', 'Floors from Mass'), 'massFloors'), soon(t('Paredes da massa', 'Walls from Mass'), 'massWalls')]), soon(t('Telhado por face', 'Roof by Face'), 'massRoofFace'), soon(t('Parede por face', 'Wall by Face'), 'massWallFace'), soon(t('Forro por face', 'Ceiling by Face'), 'massCeilFace'), soon(t('Piso por face', 'Floor by Face'), 'massFloorFace')),
    // Terreno, lote e análise (frente do terreno): Topografia e Editar terreno, Rótulo de curva e Cota de ponto já funcionam; o resto é das fichas T3, P3 a P5 e U2.
    panel('mas-terreno', t('Terreno', 'Site Modeling'),
      split(tool('terrain', 'large', { label: t('Topografia', 'Toposurface'), icon: 'terrTopo' }), [act('terrenoPontos', 'small'), act('terrenoCurvas', 'small'), act('importTerreno', 'small')], t('Topografia', 'Toposurface')),
      act('editTerreno'),
      // Região de terreno (ficha T3): UM ToolId (`terrainRegion`) com três predefinições; a "Região de terreno" do menu abre a ferramenta e o papel se escolhe na barra de opções.
      split(act('regiaoSubdivisao'), [tool('terrainRegion', 'small', { label: t('Região de terreno', 'Terrain Region'), icon: 'terrRegion' })], t('Subdivisão', 'Subregion')),
      split(act('regiaoPlataforma'), [act('regiaoPlataformaElemento')], t('Plataforma', 'Building Pad')),
      act('regiaoNivelada'),
      soon(t('Componente de terreno', 'Site Component'), 'terrSiteComp')),
    // Vegetação junto do terreno; os rótulos das ferramentas vêm do dicionário (`tool_*`), em todos os idiomas.
    panel('vegetacao', t('Vegetação', 'Vegetation'), tool('planta'), tool('pincel'), tool('trepadeira'), stack(act('schedVegetacao', 'small', t('Quantitativo', 'Schedule')))),
    // Linhas de propriedade (ficha P3): a ferramenta `lot` (Desenhar) e o diálogo Por tabela…; Índices do lote (ficha P4) abre a tabela; Envelope legal (P5) segue `soon`.
    panel('mas-lote', t('Lote', 'Lot'), split(tool('lot', 'large', { label: t('Linhas de propriedade', 'Property Line'), icon: 'lotLines' }), [act('loteDesenhar', 'small'), act('lotePorTabela', 'small')], t('Linhas de propriedade', 'Property Line')), act('indicesLote'), soon(t('Envelope legal', 'Legal Envelope'), 'lotEnvelope')),
    panel('mas-analise', t('Análise do terreno', 'Site Analysis'),
      act('corteAterro'),
      act('mapaCorteAterro'),
      tool('terrainLabel', 'large', { label: t('Rótulo de curva', 'Contour Label'), icon: 'terrContourLabel' }),
      tool('terrainSpot', 'large', { label: t('Cota de ponto', 'Spot Elevation'), icon: 'terrSpot' })),
  ),
  tab('colaborar', t('Colaborar', 'Collaborate'),
    panel('col-comunicar', t('Comunicar', 'Communicate'),
      act('collabSession', 'large', t('Colaborar', 'Collaborate')),
      act('collabShare', 'large', t('Compartilhar link', 'Share Link')),
      act('collabJoin', 'large', t('Entrar na sessão', 'Join Session')),
      act('collabPeers', 'large', t('Participantes', 'Participants')),
    ),
    panel('col-sincronizar', t('Sincronizar', 'Synchronize'),
      act('collabSync', 'large', t('Sincronizar', 'Synchronize')),
      act('collabActivity', 'large', t('Histórico da sessão', 'Session History')),
    ),
    panel('col-gerenciar', t('Gerenciar colaboração', 'Manage Collaboration'),
      act('collabWorksets', 'large', t('Conjuntos de trabalho', 'Worksets')),
      soon(t('Opções de design', 'Design Options'), 'designOptions'),
    ),
    p('col-coordenar', t('Coordenar', 'Coordinate'), [t('Copiar/monitorar', 'Copy/Monitor')], [t('Verificar interferências', 'Interference Check')]),
  ),
  // Aba Suplementos: parte FIXA (gerenciador de plugins de integração, docs/plugins) + painéis contribuídos por manifestos
  // (ADR 0057). Os painéis dos suplementos ativos entram em tempo de execução via `withPluginPanels` (`pluginRibbon.ts`);
  // sem nenhum suplemento ativa, a aba é só "Ferramentas externas", como antes.
  SUPLEMENTOS_TAB,
];
