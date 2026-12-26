/* eslint-disable max-lines */
import type { DimensionElementRef, DimensionStyle } from './dimensionContract.ts';
import type { EstiloDetalhamentoConfig } from './estiloDetalhamento.ts';
import type { TagFamily } from './tagFamily.ts';
import type { LotFamily, TerrainTextFamily } from './terrainLotFamilies.ts';
import type { TerrainType } from './terrainTipo.ts';
import type { NorthArrowFamily, RevisionCloudFamily, RoomLabelFamily, SpotFamily, TextFamily } from './annotationFamilies.ts';
import type { DimensionFamily } from './dimensionFamily.ts';
import type { Vec2 } from '@hestia/geom';
import type { Stair, StairType } from './stairTypes.ts';
import type { Pool, PoolType } from './poolTypes.ts';
import type { Brise, TipoBrise } from './briseTypes.ts';
import type { Espalhamento, Planta, Trepadeira, VentoCena, MedidaEspecie } from './vegetacaoTypes.ts';
import type { Ramp, RampType } from './rampTypes.ts';
import type { GuardaCorpo, TipoGuardaCorpo } from './guardaCorpoTypes.ts';
import type { Terrain, TerrainRegion } from './terrainTypes.ts';
import type { Lot } from './lotTypes.ts';
import type { Localizacao } from './localizacao.ts';
import type { Mass } from './massTypes.ts';
import type { PerfilNorma } from './guardaCorpoNorma.ts';
import type { ViewRange } from './viewRange.ts';
import type { Sheet, SheetViewLabelConfig, ProjectTitleData } from './sheet.ts';
import type { SheetTemplate, StampTemplate } from './stamp.ts';
import type { ProjectStampField } from './stampFields.ts';
import type { View3DPoint } from './view3dPoints.ts';
import type { Grid, GridType } from './grid.ts';
import type { GraphicsCategory, ProjectGraphics, View3DSettings, ViewGraphics, ViewHidden } from './graphics.ts';
import type { UserPenSet } from './penSets.ts';
import type { LineStyle } from './lineStyles.ts';
import type { FilledRegionType } from './filledRegionTypes.ts';
import type { SectionAnnotations, SectionDimRef } from './sectionAnnotations.ts';
import type { Opening, OpeningLineConvention, OpeningType } from './openingTypes.ts';
import type { ProfilePreset } from './openingComposition.ts';
import type { Familia } from './familia/tipos.ts';
import type { ConexaoComponente, SistemaMep } from './sistemasMep.ts';
import type { CircuitoEletrico, QuadroEletrico } from './circuitosEletricos.ts';
import type { BarramentoQuadro, CoresLigacoesQuadro, LigacaoInternaQuadro, PenteQuadro, TrilhoQuadro } from './quadroTipos.ts';
import type { ComandoEletrico, DimensionamentoEletrico, EdicaoTipoTubulacao, FiltroSistemasVista, NotaProjetoEditada, RotaFuga } from './mep029Tipos.ts';
import type { EspecificacoesPreventivo } from './preventivoEspecificacoes.ts';
import type { EtiquetasMep } from './etiquetasMep.ts';
import type { Catalogo } from './familia/catalogo.ts';
import type { DimensionSettings } from './dimensionSettings.ts';
import type { UnitsSettings } from './units.ts';
import type { AreaPlan, ColorScheme, RoomCategory } from './areaPlan.ts';
import type { ProjectRender } from './renderSettings.ts';
import type { ArmaduraDef } from './armadura.ts';
import type { Discipline, PlanView } from './planView.ts';
import type { PlanProjection } from './projections.ts';
import type { View3DView } from './view3dViews.ts';
import type { DisciplineProfile, ProjectDiscipline } from './disciplineProfile.ts';
import type { ChaveDePeca } from './categoriasDePeca.ts';
import type { DxfLayerStyle } from './dxfLayerStyle.ts';
import type { CadDrawing } from './cad.ts';
import type { CopyLink } from './copyLink.ts';
import type { FacePaintEntry } from './facePaint.ts';
import type { CurtainInstance, CurtainPanelType, CurtainSpec, MullionType } from './wallCurtainTypes.ts';
import type { Column, ColumnType } from './column.ts';
import type { Beam, BeamType } from './beam.ts';
import type { Footing, FootingType, Pile, PileType } from './footing.ts';
import type { MaterialAparencia, MaterialFisico, MaterialGraficos, MaterialIdentidade, MaterialTermico } from './materialBlocks.ts';
import type { Furniture, FurnitureProjectData } from './furniture/types.ts';
import type { SobreposicoesDe } from './sobreposicoes.ts';
import type { ConjuntoSimbolos } from './conjuntosSimbolos.ts';
import type { Lang } from './i18n.ts';
import type { ModuloQuadro } from './quadroModulos.ts';
import type { EscalaDetalhamentoPeca, EscalasDetalhamento } from './detalhamentoEscalas.ts';

export type Id = string;
/** v33: apresentação por disciplina (tom + clareamento + opacidade) em `DisciplineProfile` e `PlanView.tones`, terreno/lote em Arquitetura e vistas 3D salvas (`Project.view3dViews`) (plano de UX das disciplinas, 2026-11-23). A migração 32 → 33 é identidade: tudo é opcional e ausente vale o comportamento anterior; o bump existe porque um programa antigo ignoraria os campos novos e os apagaria ao salvar. */
/** v32: perfis de disciplina (`Project.disciplineProfiles`), disciplinas do projeto (`Project.disciplines`), remapeamento de categoria (`Project.categoryDiscipline`), disciplina da planta padrão (`Level.discipline`) e do 3D (`View3DSettings.discipline`), decisão 0060, adendo 3. A migração 31 → 32 só avança a versão: dados novos são opcionais e ausentes valem predefinido, e assim um programa antigo recusa um arquivo 32 em vez de apagá-los ao salvar. */
/** v31: `Project.planViews` (plantas de piso adicionais por disciplina, decisão 0060; opcional, ausente = nenhuma): a migração 30 → 31 só avança a versão, e assim um programa antigo recusa um arquivo 31 em vez de apagar a coleção ao salvar. */
/** v30: campos novos opcionais e aditivos: móveis da Biblioteca (`component`, `Project.componentFamilies`), móveis importados (`Furniture`, `Project.furniture`) e tipo de terreno (`suavizarCurvas`, `toleranciaSuavizacao`). A migração 29 → 30 só avança a versão, e assim um programa antigo recusa um arquivo 30. */
/** v29: terreno, região de terreno, lote e `localizacao` do projeto: a migração 28 → 29 só avança a versão (terreno virou 29 ao integrar com a main, que usou 26 a 28 para massa, parede inclinada e tríade estrutural). */
/** v28: tríade estrutural (pilar, viga, sapata): a migração 27 → 28 popula os tipos padrão ausentes. */
/** v27: `Wall.tilt` (parede inclinada, opcional; ausente = vertical): a migração 26 → 27 só avança a versão. */
/** v26: massa conceitual (`Mass`, kind 'mass'). Arquivo antigo não tem massas: a migração 25 → 26 só avança a versão. */
/** v34: `Component.inclinacao`, `Component.ligacoes` e `Project.sistemasMep` (ADR 0061, ficha B1). A migração 33 → 34 é identidade: tudo é opcional e ausente vale o comportamento anterior; o bump existe porque um programa antigo ignoraria os campos e os apagaria ao salvar. */
/** v35: `Project.circuitosEletricos` e `Project.quadrosEletricos` (ficha C4), `Corpo.furar` (D2) e `Ligacao.flexivel` (F2). A migração 34 → 35 é identidade: tudo é opcional e aditivo; o bump existe porque um programa antigo ignoraria esses campos e os apagaria ao salvar (agora o recusa). */
/** v37: campos novos da 0.2.9, todos opcionais e aditivos (ficha M00): `Project.tiposTubulacaoEdicoes`, `notasProjeto`, `comandosEletricos`, `proximoPassoIgnorados`, `dimensionamentoEletrico`, `rotasFuga`, `Component.caixaId` e o filtro `sistemas` em `Level`, `PlanView`, `SectionView` e `View3DSettings`. A migração 36 → 37 é identidade; o bump existe porque um programa antigo ignoraria esses campos e os apagaria ao salvar (agora o recusa). Número final decidido na junção com a main. */
export const SCHEMA_VERSION = 37;

export type { Column, ColumnType, ColumnShape } from './column.ts';
export type { Beam, BeamType, BeamShape, BeamJustify } from './beam.ts';
export type { Footing, FootingType, Pile, PileType } from './footing.ts';
export type { ArmaduraApoioSuperiorEscada, NegativaNoApoio, Stair, StairCurve, StairGenerator, StairLanding, StairRun, StairRunStyle, StairSpiralParams, StairType, StairUndersideStyle } from './stairTypes.ts';
export type { Pool, PoolInternal, PoolInternalKind, PoolMepKind, PoolMepPoint, PoolShape, PoolShapeParams, PoolSide, PoolSpaLink, PoolTrough, PoolType } from './poolTypes.ts';
export type { BorrachaEspalhamento, Espalhamento, FormaEspalhamento, HospedeiroPlanta, ItemMisturaVegetacao, Planta, PortePlanta, Trepadeira, VentoCena } from './vegetacaoTypes.ts';
export type { Brise, EstruturaBrise, ModulosBrise, SecaoRipaBrise, SentidoRipasBrise, TipoBrise, TipoModuloBrise } from './briseTypes.ts';
export type { Ramp, RampInputMode, RampNormProfile, RampNormRow, RampShape, RampType } from './rampTypes.ts';
export type { GuardaCorpo, TipoGuardaCorpo } from './guardaCorpoTypes.ts';
export type { Terrain, TerrainRegion } from './terrainTypes.ts';
export type { Lot } from './lotTypes.ts';
export type { Mass } from './massTypes.ts';
export type * from './openingTypes.ts';

/** Funções de camada, no modelo do Revit (docs/05 §1). */
export type LayerFunction = 'structure' | 'substrate' | 'thermal' | 'membrane' | 'finish1' | 'finish2';

/**
 * Hachura de superfície. `gesso` é a do forro (tracejado leve), definida no tipo de forro (decisão 0021, D3).
 * Os novos padrões (`brick`, `concrete`, `timber`, `insulation`, `earth` e os por primitivas `cmu`, `exposedBrick`,
 * `rcConcrete`, `stone`, `gravel`, `sand`, `eps`, `woolZigzag`, `gypsum`, `timberEnd`, `steel`) são aditivos: arquivos antigos
 * continuam válidos.
 */
export type HatchKind = 'solid' | 'diagonal' | 'cross' | 'dots' | 'gesso' | 'none' | 'brick' | 'concrete' | 'timber' | 'insulation' | 'earth' | 'cmu' | 'exposedBrick' | 'rcConcrete' | 'stone' | 'gravel' | 'sand' | 'eps' | 'woolZigzag' | 'gypsum' | 'timberEnd' | 'steel' | 'horizontal' | 'vertical' | 'fill' | 'grass' | 'glass' | 'aluminum' | 'water' | 'tileGrid' | 'planks';

export interface Material {
  id: Id;
  name: string;
  /** Cor de aparência (3D e preenchimento de planta), #rrggbb. */
  color: string;
  /** Hachura de corte em planta. */
  hatch: HatchKind;
  /** Rugosidade/brilho simples para o 3D (0 fosco … 1 espelhado). */
  gloss: number;
  /** Opacidade 0..1 (vidro). */
  opacity: number;
  cost: number;
  /** Unidade do custo/quantitativo. */
  unit: 'm2' | 'm3' | 'm';
  /** Blocos opcionais (decisão 0056). Ausente = comportamento anterior. Leia sempre por `materialEfetivo`. */
  identidade?: MaterialIdentidade;
  graficos?: MaterialGraficos;
  aparencia?: MaterialAparencia;
  fisico?: MaterialFisico;
  termico?: MaterialTermico;
  /**
   * Categoria de material (`wood`, `metal`, `glass`...; texto minúsculo, até 32 caracteres). Opcional: ausente = sem
   * categoria. Usada pelos blocos importados. Sem migração de esquema.
   */
  category?: string;
}

export interface Layer {
  function: LayerFunction;
  materialId: Id;
  /** Espessura em metros. Membrana pode ter 0. */
  thickness: number;
  /** Retorno no vão e nas extremidades (docs/05 §2). */
  wraps: boolean;
  /** Substitui a prioridade padrão da função (avançado). */
  priority?: number;
  /** Término na junção (decisão 0023 §2, P8): até onde a camada vai sobre a parede. Ausente = `auto`. Só pisos e lajes. */
  termino?: LayerTermino;
  /**
   * Limite no perímetro externo (decisão 0027): até onde a camada vai na **borda da edificação**, independente do
   * `termino` (que governa as paredes internas). `parede` = até a face externa da parede, atravessando o acabamento
   * externo; `nucleo` = passa sob o acabamento externo e para na face externa do núcleo. Ausente = contorno do elemento,
   * como antes. Só pisos e lajes.
   */
  limiteExterno?: LayerLimiteExterno;
  /** Ajuste opcional da textura PBR na camada (escala em m e rotação em graus, ex. 0/45/90). Sem migração de esquema. */
  textura?: { escalaMetros?: number; rotacao?: number };
}

/**
 * Limite da camada no perímetro externo (decisão 0027): `parede` (até a face externa da parede, incluindo o acabamento
 * externo) ou `nucleo` (até a face externa do núcleo, sob o acabamento externo). Ausente: o contorno do elemento manda.
 */
export type LayerLimiteExterno = 'parede' | 'nucleo';

/**
 * Término de uma camada de piso ou de laje nas paredes (decisão 0023 §2; regras por camada, decisão 0025): `auto`
 * (núcleo do piso até o núcleo da parede, o resto até a face de acabamento), `face` (até a face de acabamento da parede),
 * `nucleo` (até o núcleo da parede), `passa` (passa por baixo da parede, sem recorte), `{ ate: { prioridade } }` (até a
 * primeira camada da parede de prioridade efetiva ≤ N, 1 a 9) ou `{ cm }` (deslocamento a partir da face de acabamento,
 * positivo avança sobre a parede, negativo recua).
 */
export type LayerTermino = 'auto' | 'nucleo' | 'face' | 'passa' | { cm: number } | { ate: { prioridade: number } } | { camada: TerminoCamada };

/**
 * Função de camada de parede que o término por camada de piso ou de laje pode apontar (decisão 0054): as funções reais
 * (`LayerFunction`) mais `eixo`, a linha de eixo da parede (centro da espessura total).
 */
export type FuncaoRefParede = 'structure' | 'substrate' | 'thermal' | 'membrane' | 'finish1' | 'finish2' | 'eixo';

/**
 * Término por camada da parede (decisão 0054): a camada do piso ou da laje para na camada da parede de função `funcao`, no
 * `lado` pedido da parede em relação ao lado da laje (`proximo` = o mesmo lado, `distante` = o lado oposto), na `face` dela
 * (`proxima` = a voltada para a laje, `meio`, `distante`), mais `cm` (positivo avança para dentro da parede, negativo recua).
 */
export interface TerminoCamada {
  funcao: FuncaoRefParede;
  lado: 'proximo' | 'distante';
  face: 'proxima' | 'meio' | 'distante';
  cm: number;
}

/** Em que lados os acabamentos "envolvem" (retornam) nos vãos e nas extremidades da parede. */
export type WrapMode = 'none' | 'interior' | 'exterior' | 'both';

/**
 * Faixa vertical aplicada sobre uma face da parede (Revit: sweeps/reveals): rodapé, barra de azulejo, friso.
 * Fica FORA da espessura da parede, entre as alturas z0 e z1 acima da base.
 */
export interface WallStrip {
  id: Id;
  name: string;
  side: 'exterior' | 'interior';
  materialId: Id;
  thickness: number;
  z0: number;
  z1: number;
}

/** Família do tipo de parede (decisão 0056). Ausente = 'basic' (todos os arquivos antigos). Fixada na criação do tipo. */
export type WallFamily = 'basic' | 'curtain';

export interface WallType {
  id: Id;
  name: string;
  description: string;
  code: string;
  /** Camadas da face EXTERNA para a INTERNA. Na cortina é só a camada-sombra (§4.1 da decisão 0056): não é fonte de verdade. */
  layers: Layer[];
  /** Família do tipo. Ausente = 'basic'. Não muda depois que o tipo é criado (decisão 0056, §4.7). */
  family?: WallFamily;
  /** Sistema da parede cortina: obrigatório quando `family === 'curtain'`; ignorado nas demais (decisão 0056, §4.2). */
  curtain?: CurtainSpec;
  /** Retorno dos acabamentos nos vãos (docs/05 §2); a família da abertura pode substituir. */
  wrapInserts: WrapMode;
  /** Retorno dos acabamentos nas extremidades livres. */
  wrapEnds: WrapMode;
  strips: WallStrip[];
  /** Custo por metro quadrado de face de parede (em reais por metro quadrado). 0 quando não informado. */
  cost: number;
  /** Transmitância térmica U (W por metro quadrado kelvin). null quando não informada. */
  thermalU: number | null;
  /** Isolamento acústico aéreo Rw (dB). null quando não informado. */
  acousticRw: number | null;
  /** Resistência ao fogo (minutos). null quando não informada. */
  fireRating: number | null;
  /** Fabricante ou sistema construtivo de referência. Texto livre. */
  manufacturer: string;
  /** Marca o tipo como estrutural (parede de concreto, alvenaria estrutural etc.). Ausente = false. */
  estrutural?: boolean;
  /** Regras paramétricas de armadura do tipo (ver `armadura.ts`). Ausente = sem regras. */
  armadura?: ArmaduraDef[];
  /** Recobrimento padrão do tipo (mm) usado quando a regra não define `recobrimentoMm`. Ausente = 25 mm. */
  recobrimentoMm?: number;
}

export type LocationLine =
  | 'wallCenter'
  | 'coreCenter'
  | 'finishExterior'
  | 'finishInterior'
  | 'coreExterior'
  | 'coreInterior';

/** Tipos de junção no canto entre duas paredes (docs/05 §9): encosto (padrão) e esquadria. */
export type JoinKind = 'butt' | 'miter';

export interface JoinConfig {
  kind: JoinKind;
  /** Inverte qual parede domina (quem atravessa no encosto). Padrão: a mais antiga domina. */
  flip: boolean;
  /**
   * Parede inclinada em continuação com inclinação diferente (etapa R): 'degrau' (ausente) = o topo faz degrau e o aviso
   * `inclinacoesDiferentesEmContinuacao` aponta; 'cunha' = um prisma triangular fecha o degrau. Campo opcional, sem migração.
   */
  transicao?: 'degrau' | 'cunha';
}

export interface Level {
  id: Id;
  name: string;
  elevation: number;
  /** Intervalo de vista da planta deste nível (decisão 0013). Cotas relativas à elevação. */
  viewRange: ViewRange;
  /** Gráficos da planta deste nível (decisão 0015); ausente = padrão. */
  graphics?: ViewGraphics;
  /** Elementos/categorias ocultos na planta de piso deste nível (Hide in View). */
  hidden?: ViewHidden;
  /** Filtro de sistemas da planta padrão deste nível (ficha M60); ausente = todos os sistemas normais. */
  sistemas?: FiltroSistemasVista;
  /**
   * Disciplina da planta PADRÃO deste nível (ausente = `DEFAULT_DISCIPLINE`, arquitetura, que é o comportamento de
   * hoje). Dado inválido é ignorado na leitura (cai na padrão), nunca quebra.
   */
  discipline?: Discipline;
  /** Elementos/categorias ocultos na planta de cobertura deste nível (vista separada da planta de piso). */
  roofHidden?: ViewHidden;
  /** Cotas permanentes da planta (decisão 0019); ausente = nenhuma. */
  dimensions?: Dimension[];
  /** Textos de anotação da planta (decisão 0019); ausente = nenhum. */
  texts?: TextNote[];
  /** Linhas de detalhe independentes do modelo, específicas desta vista. */
  detailLines?: DetailLine[];
  /** Regiões preenchidas/de máscara específicas desta vista. */
  detailRegions?: DetailRegion[];
  /** Etiquetas associativas de elementos nesta vista. */
  tags?: ElementTag[];
  /** Cotas de elevação e coordenadas de ponto nesta vista. */
  spots?: SpotAnnotation[];
  /** Nuvens de revisão nesta vista. */
  revisionClouds?: RevisionCloud[];
  /** Símbolos de anotação (ex.: Seta norte) nesta vista. */
  symbols?: SymbolAnnotation[];
  /** Linhas de separação de ambiente (decisão 0031 §3; Revit: Room Separation Line); ausente = nenhuma. */
  roomSeparators?: RoomSeparator[];
  /**
   * Projeções entre plantas desta planta de piso (issue #64). Ausente = a linha predefinida (planta do nível acima,
   * contorno externo, tracejada); lista vazia = nenhuma. Campo opcional e aditivo: não muda `SCHEMA_VERSION`.
   */
  projections?: PlanProjection[];
}

/** Linha de separação de ambiente: divide a área livre entre paredes em dois ambientes (Revit: Room Separation Line). */
export interface RoomSeparator {
  id: Id;
  a: Vec2;
  b: Vec2;
}

/**
 * Referência de uma extremidade da cota a uma extremidade de parede: a cota acompanha a parede.
 * `axis` projeta a ponta no eixo da cota (cadeias de um lado da planta): a medida usa só a coordenada
 * ao longo do lado e a ponta continua associativa. Sem `axis`, vale o ponto exato da parede (cota alinhada).
 */
export interface DimensionRef {
  wallId: Id;
  end: 'a' | 'b';
  axis?: 'x' | 'y';
}

/** Lado da cota angular: menor (0..π), maior (suplementar, 0..π) ou a volta reflexa (π..2π). */
export type AngularDimensionSide = 'minor' | 'major' | 'reflex';

/**
 * Cota angular: duas referências (chaves do Alinhar) e a geometria já resolvida para o desenho.
 * O valor é em radianos; `from`/`to` são as direções (unitárias) das referências a partir de `center`.
 * `side` guarda se o usuário escolheu o ângulo menor, o maior ou a volta (arco reflexo > π).
 */
export interface AngularDimension {
  /** Chave da feição do Alinhar (ex.: `w1:face:hi`), para reencontrar a referência. */
  refA: string;
  refB: string;
  center: Vec2;
  from: Vec2;
  to: Vec2;
  radius: number;
  side: AngularDimensionSide;
  /**
   * Só na volta: qual lado ela complementa (`minor` ou `major`). Ausente = `minor`, o que mantém os arquivos
   * antigos e as cotas criadas antes do modo reflexo válidos.
   */
  base?: 'minor' | 'major';
  /** Ângulo em radianos; em `reflex`, fica em (π, 2π]. */
  value: number;
  /**
   * Linhas de chamada: quando a ponta do arco passa do trecho da referência, liga a extremidade do trecho à ponta
   *. O arco fica sobre as retas prolongadas; estas linhas mostram de onde ele vem.
   */
  links?: Array<[Vec2, Vec2]>;
  /** Texto fixo que substitui o valor medido. */
  text?: string;
  textHeight?: number;
  precision?: 0 | 1 | 2 | 3;
  tickStyle?: 'slash' | 'arrow' | 'dot';
}

/** Cota alinhada entre `a` e `b` (decisão 0019). O valor é a distância entre os pontos resolvidos. */
export interface Dimension {
  id: Id;
  a: Vec2;
  b: Vec2;
  offset: number;
  /** Pontas associativas: `DimensionRef` (parede+ponta) ou `DimensionElementRef` (elemento+feição, ver dimensionRefs.ts). */
  refs?: { a?: DimensionRef | DimensionElementRef; b?: DimensionRef | DimensionElementRef };
  /** Pontas associativas de uma cota de corte/elevação (ponto de captura de um elemento na vista); só vale em `SectionAnnotations`. A planta ignora. */
  secRefs?: { a?: SectionDimRef; b?: SectionDimRef };
  /** Quando presente, a cota é angular e `a`/`b` guardam o centro e um ponto de apoio. */
  angular?: AngularDimension;
  /** Texto fixo que substitui o valor medido no desenho; vazio ou ausente mostra o valor medido. */
  text?: string;
  /** Direção de medida. Ausente mantém compatibilidade com cotas alinhadas antigas. */
  mode?: 'aligned' | 'horizontal' | 'vertical';
  /** Formatação opcional da leitura, em metros por padrão. */
  /** Unidade da cota: 'project' (ou ausente) segue as unidades do projeto; valores antigos m/cm/mm são mantidos. */
  unit?: 'm' | 'cm' | 'mm' | 'project';
  /** Mostra a unidade depois do valor; ausente segue o estilo da cota. Aditivo: `false` imprime só o número. */
  showUnit?: boolean;
  precision?: 0 | 1 | 2 | 3;
  prefix?: string;
  suffix?: string;
  /** Altura em mm de papel; ausente usa o padrão da categoria. */
  textHeight?: number;
  tickStyle?: 'slash' | 'arrow' | 'dot';
  /** Família de cotas (aparência nomeada); ausente usa o estilo global do projeto (`settings.dimensionStyle`). */
  familyId?: Id;
  /** Posição manual do texto em coordenadas do modelo. */
  textAt?: Vec2;
  /**
   * Cotovelo da linha de chamada do valor (modelo/vista): a chamada vai da origem (meio do trecho medido) ao cotovelo e
   * dele ao trecho reto junto ao texto. Ausente = chamada reta (sobe da origem à altura do texto).
   */
  leaderElbow?: Vec2;
  /** `false` = sem linha de chamada (o texto afastado fica solto); ausente ou `true` = com chamada, como sempre. */
  leader?: boolean;
  /** Cota travada: editar o valor não move os elementos associados (a medida fica como está). Ausente = destravada. */
  locked?: boolean;
}

/** Texto de anotação: `at` é o ponto de inserção (centro), `height` em mm de papel, `rotation` em graus. */
export interface TextNote {
  id: Id;
  at: Vec2;
  text: string;
  height: number;
  rotation: number;
  /** Família de texto associada (fonte, tamanho, fundo, seta do líder). */
  familyId?: Id;
  /** Largura da caixa em mm de papel; ausente mantém texto sem quebra. */
  width?: number;
  /** Desenha a caixa (moldura) em volta do texto; ausente = só texto. */
  frame?: boolean;
  /** Pontos de chamada em coordenadas de modelo, do elemento até a caixa. */
  leader?: Vec2[];
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  align?: 'left' | 'center' | 'right';
}

/** Linha gráfica de detalhamento, vista-específica. */
export interface DetailLine {
  id: Id; a: Vec2; b: Vec2;
  /** Estilo de linha do projeto (`Project.lineStyles`); ausente = o equivalente ao `style` antigo (ver `detailLineStyleId`). */
  styleId?: Id;
  /** Rótulo de comprimento desta linha: `true`/`false` força; ausente herda do estilo. */
  showLength?: boolean;
  /** Obsoleto (arquivos antigos): lido como estilo Fina/Oculta/Demolir quando falta `styleId`. Não é mais gravado. */
  style?: 'solid' | 'dashed' | 'dotted';
  /**
   * Flecha do arco (m), como `Wall.sag`: distância do meio do arco à corda, positiva à ESQUERDA de a→b.
   * Ausente (ou ~0) = linha reta. Limitada a metade da corda (arco de até 180°); ver `detailLineSegments`.
   */
  sag?: number;
}

/** Ordem de desenho da região preenchida em relação ao modelo (`'front'` = na frente, `'back'` = atrás). */
export type DetailRegionPosition = 'front' | 'back';

/** Região 2D vista-específica; pode ter furos, tipo paramétrico e ordem (na frente ou atrás do modelo). */
export interface DetailRegion {
  id: Id;
  boundary: Vec2[];
  /** Furos internos (anéis fechados); ausente = sem furos. */
  holes?: Vec2[][];
  /** Tipo da família de região preenchida (`Project.filledRegionTypes`); ausente só em arquivos antigos antes da conversão. */
  typeId?: Id;
  /** Posição em relação ao modelo: `'front'` (padrão) ou `'back'`. */
  position?: DetailRegionPosition;
  /** @deprecated Campo legado; migrado na leitura para `typeId`. */
  color?: string;
  /** @deprecated Campo legado; migrado na leitura para `typeId` (Máscara). */
  mask?: boolean;
}

/** Vínculo opcional de uma etiqueta com uma posição de armadura (chamada de barra/grupo da tabela de ferros). */
export interface ArmaduraChamadaInfo {
  /** Chave estável da posição (`PosicaoBarra.chave`). */
  chave: string;
  /** Verdadeiro depois que o usuário arrastou: o afastamento automático para de mover o rótulo. */
  manual?: boolean;
  /** Mostra o desenho da barra desdobrada ao lado da chamada; ausente = sim (automático para barras dobradas). */
  forma?: boolean;
}

/** Etiqueta vinculada ao elemento: o valor é consultado no modelo e se atualiza junto com ele. */
export interface ElementTag {
  id: Id;
  hostId: Id;
  at: Vec2;
  /** Parâmetro único (comportamento antigo); com `familyId` o rótulo vem do modelo da família. */
  property: 'type' | 'name' | 'mark' | 'level' | 'width' | 'height';
  /** Família de etiqueta (modelo do rótulo, forma e tamanho); ausente = `property` como antes. */
  familyId?: Id;
  leader?: boolean;
  orientation?: 'horizontal' | 'vertical';
  /** Chamada de armadura (opcional, aditivo): quando presente, o texto é a chamada da posição e o líder vai até a barra. */
  armadura?: ArmaduraChamadaInfo;
}

/** Cota de elevação ou coordenada de ponto (Revit: Spot Elevation / Spot Coordinate). */
export interface SpotAnnotation {
  id: Id;
  kind: 'elevation' | 'coordinate';
  /** Ponto medido no modelo (ou em (t, z) no corte). */
  target: Vec2;
  /** Ponto do texto/ombro. */
  at: Vec2;
  /** Cotovelo opcional da linha de chamada. */
  elbow?: Vec2;
  familyId?: Id;
  showLeader?: boolean;
  /** Cota do ponto medido em PLANTA (z do projeto, m); ausente = a cota do nível da vista. No corte vale `target.y`. */
  z?: number;
}

/** Nuvem de revisão única com arcos paramétricos. */
export interface RevisionCloud {
  id: Id;
  points: Vec2[];
  closed: boolean;
  familyId?: Id;
  revisionTag?: string;
  comments?: string;
}

/** Símbolo gráfico único (ex.: Seta Norte). */
export interface SymbolAnnotation {
  id: Id;
  kind: 'northArrow';
  at: Vec2;
  rotation: number;
  familyId?: Id;
}

/** Ponto do perfil superior: `t` = distância ao longo de a→b; `h` = altura do topo acima da base da parede. */
export interface ProfilePoint {
  t: number;
  h: number;
}

export interface Wall {
  id: Id;
  kind: 'wall';
  typeId: Id;
  levelId: Id;
  a: Vec2;
  b: Vec2;
  baseOffset: number;
  /** Se definido, o topo é esse nível + topOffset; senão usa `height`. */
  topLevelId: Id | null;
  height: number;
  topOffset: number;
  /**
   * Base anexada ao piso do mesmo nível que cobre o ponto médio da parede: a base sobe até a face superior do piso.
   * Ausente = false (arquivos antigos). A cota é calculada no engine (wallZRange), não aqui.
   */
  attachBottomToFloor?: boolean;
  /** Topo anexado ao piso do nível `topLevelId` que cobre o ponto médio: o topo desce até a face inferior do piso. */
  attachTopToFloor?: boolean;
  /** Topo ajustado à face inferior do telhado que cobre a parede (empenas e frontões); cálculo no engine. */
  attachTopToRoof?: boolean;
  /**
   * Telhado escolhido para o topo anexado (comando Anexar topo). Ausente = qualquer telhado que cubra o eixo, como antes.
   * Se o telhado não existir mais, a parede fica na altura normal e o aviso C2 aparece.
   */
  attachTopRoofId?: Id;
  /**
   * Com `attachTopToRoof`: o topo acompanha a face inferior do telhado em TODA a espessura da parede (o ponto mais baixo
   * do eixo e das duas faces), como Attach Top/Base do Revit e Trim to Roof do ArchiCAD; a parede nunca fura a água.
   * Ausente/false (paredes antigas): só o eixo, como antes.
   */
  attachTopRoofFull?: boolean;
  /**
   * Topo anexado ao forro escolhido (comando Anexar topo/base): a parede sobe (ou desce) até a face INFERIOR do forro.
   * Ausente = nenhum forro escolhido. Cálculo no engine (`wallZRange`), como o telhado e o piso.
   */
  attachTopToCeilingId?: Id;
  locationLine: LocationLine;
  /** Inverte qual lado é o externo (padrão: externo à esquerda de a→b). */
  flipped: boolean;
  noJoinStart: boolean;
  noJoinEnd: boolean;
  /** Configuração da junção na extremidade `a` / `b` (vale quando há outra parede no mesmo ponto). */
  joinStart: JoinConfig;
  joinEnd: JoinConfig;
  /**
   * Flecha do arco em metros: distância do meio do arco à corda, positiva à esquerda de a→b.
   * 0 = parede reta. Limitada a metade da corda (arco de até 180°).
   */
  sag: number;
  /**
   * Perfil superior editado (Revit: Editar perfil, só o contorno de cima): topo poligonal por altura em função de `t`
   * (empena, topo inclinado, degraus — dois pontos com o mesmo `t` fazem um degrau). Fora do intervalo dos pontos o
   * topo se mantém na altura do ponto mais próximo. `null` = topo reto por `height`/nível. Só em parede reta.
   */
  topProfile: ProfilePoint[] | null;
  /**
   * Inclinação em graus a partir da vertical; positivo = o topo desloca para a ESQUERDA de a→b (mesma convenção do sinal
   * de `sag`). Ausente = 0 = parede vertical. A rotação é em torno da LINHA DE BASE (a base não se move). Até a Fase 3 não
   * pode coexistir com `topProfile`. Validação em `wallTiltIssue` (|tilt| ≤ 60, arco inclinado para o centro).
   */
  tilt?: number;
  /** Instância da parede cortina (decisão 0056, §4.3): só intenções (sobrescritas), nunca geometria. Ausente = parede comum. */
  curtain?: CurtainInstance;
  /** Massa e nível de que veio a parede (ficha D2); ausente em parede comum. Some ao copiar (a cópia é parede comum). */
  origemMassa?: OrigemMassa;
  mark: string;
  comments: string;
  /** Ordem de criação: desempata junções (docs/05 §1, ordem de junção). */
  order: number;
  /** Marca estrutural opcional da parede (ex.: PA1), única por tipo de elemento. Ausente = sem marca estrutural. */
  marca?: string;
  /** Marca travada por edição manual: a renumeração nunca a altera e reserva o número. Ausente = falsa. */
  marcaFixa?: boolean;
  /** Armadura própria da parede (substitui a do tipo quando presente; `[]` = sem barras). Ausente = usa a do tipo. */
  armadura?: ArmaduraDef[];
  /** Recobrimento padrão próprio (mm) para as regras desta parede; substitui o do tipo quando presente. Ausente = usa o do tipo. */
  recobrimentoMm?: number;
  /** Sobrescrita manual da numeração das posições da tabela de ferros: chave da barra idêntica → número da posição (N). Aditivo. */
  armaduraPosicoes?: Record<string, number>;
  /** Propriedades (psets/quantities) lidas do IFC de origem; ausente em elemento nativo ou sem pset. */
  ifcProperties?: IfcProperty[];
  /** Pintura e arte por face do elemento. Ausente = materiais padrão das camadas. */
  facePaints?: FacePaintEntry[];
}

/** Tipo de piso: camadas do topo para baixo (acabamento, contrapiso, estrutura). `wraps` não é usado. */
export interface FloorType {
  id: Id;
  name: string;
  code: string;
  description: string;
  layers: Layer[];
  /** Custo por metro quadrado (em reais), informativo. */
  cost: number;
  /** Marca o tipo como estrutural (laje/piso de concreto armado). Ausente = false. */
  estrutural?: boolean;
  /** Regras paramétricas de armadura do tipo (ver `armadura.ts`). Ausente = sem regras. */
  armadura?: ArmaduraDef[];
  /** Recobrimento padrão do tipo (mm) usado quando a regra não define `recobrimentoMm`. Ausente = 25 mm. */
  recobrimentoMm?: number;
}

/**
 * Origem de um contorno criado a partir das paredes (decisão 0023 §8.2). Quando `linked` é verdadeiro, o contorno é
 * DERIVADO no motor a cada mudança de parede e `boundary` guarda apenas o último contorno válido; quando falso (ou
 * ausente), o contorno é manual/estático e `boundary` é a fonte. O `seed` é o ponto interior em planta que localiza o
 * circuito (no perímetro externo, o ponto usado para achar a edificação). Ausente em piso/laje de arquivo antigo.
 */
export interface OutlineSource {
  mode: 'walls-finish' | 'walls-core' | 'perimeter';
  seed?: Vec2;
  linked: boolean;
  /**
   * Para onde vai o contorno quando `mode === 'perimeter'`: `'finish'` (padrão, ausente) na face externa de
   * acabamento da edificação; `'core'` na face externa do NÚCLEO das paredes (o Extend "into wall (to core)" do
   * Revit), deixando o acabamento externo fora do contorno. Ignorado nos modos `walls-finish`/`walls-core`, que já
   * dizem o lado. Decisão 0026 (T7).
   */
  extend?: 'finish' | 'core';
  /**
   * Cota de que o contorno VINCULADO é derivado (T-F): `'base'` (padrão, ausente) = contorno da parede na cota da base;
   * `'top'` = contorno do TOPO da parede em planta (em parede inclinada o topo se desloca H·tanθ). Só vale com `linked`.
   */
  reference?: 'base' | 'top';
}

/**
 * Origem de piso ou laje gerado pela massa (ficha D1, plano de massa A.7): a massa e o nível cuja fatia deu o contorno.
 * Opcional: arquivo antigo e elemento desenhado à mão não têm o campo. Não há vínculo automático: é a chave para que
 * rodar a derivação de novo substitua os gerados antes pela mesma massa e nível.
 */
export interface OrigemMassa {
  massaId: Id;
  nivelId: Id;
}

/**
 * Piso (Revit: Floor). Contorno fechado em planta (sentido qualquer) com furos. O topo do piso fica na cota do
 * nível mais `heightOffset`; as camadas descem a partir dele (a primeira camada é a de cima).
 */
export interface Floor {
  id: Id;
  kind: 'floor';
  typeId: Id;
  levelId: Id;
  boundary: Vec2[];
  holes: Vec2[][];
  /** Origem do contorno quando criado por paredes/perímetro; ausente = estático (arquivo antigo). */
  outlineSource?: OutlineSource;
  /** Massa e nível de que veio o contorno (ficha D1); ausente em piso comum. */
  origemMassa?: OrigemMassa;
  heightOffset: number;
  mark: string;
  comments: string;
  order: number;
  /** Marca estrutural opcional do piso (ex.: PI1), única por tipo de elemento. Ausente = sem marca estrutural. */
  marca?: string;
  /** Marca travada por edição manual: a renumeração nunca a altera e reserva o número. Ausente = falsa. */
  marcaFixa?: boolean;
  /** Armadura própria do piso (substitui a do tipo quando presente; `[]` = sem barras). Ausente = usa a do tipo. */
  armadura?: ArmaduraDef[];
  /** Recobrimento padrão próprio (mm) para as regras deste piso; substitui o do tipo quando presente. Ausente = usa o do tipo. */
  recobrimentoMm?: number;
  /** Sobrescrita manual da numeração das posições da tabela de ferros: chave da barra idêntica → número da posição (N). Aditivo. */
  armaduraPosicoes?: Record<string, number>;
  /** Propriedades (psets/quantities) lidas do IFC de origem; ausente em elemento nativo ou sem pset. */
  ifcProperties?: IfcProperty[];
  /** Pintura e arte por face do elemento. Ausente = materiais padrão das camadas. */
  facePaints?: FacePaintEntry[];
}

/** Tipo de laje: camadas do topo para baixo (regularização, estrutura). */
export type FuncaoLaje = 'piso' | 'cobertura' | 'fundacao';

export interface SlabType {
  id: Id;
  /** Função da laje no edifício (dado do modelo, não do nome): piso, cobertura ou fundação (radier). Ausente = inferida pela posição no modelo. */
  funcao?: FuncaoLaje;
  name: string;
  code: string;
  description: string;
  layers: Layer[];
  cost: number;
  /** Marca o tipo como estrutural (laje de concreto armado). Ausente = false. */
  estrutural?: boolean;
  /** Regras paramétricas de armadura do tipo (ver `armadura.ts`). Ausente = sem regras. */
  armadura?: ArmaduraDef[];
  /** Recobrimento padrão do tipo (mm) usado quando a regra não define `recobrimentoMm`. Ausente = 25 mm. */
  recobrimentoMm?: number;
}

/** Inclinação da face superior: cota = topZ + percent/100 × distância de `origin` ao longo de `dir` (unitário). */
export interface SlabSlope {
  origin: Vec2;
  dir: Vec2;
  percent: number;
}

/**
 * Direção da armadura principal da laje. `borda`: paralela à aresta `borda` do contorno (de `borda` a `borda + 1`);
 * `viga`: paralela à viga `vigaId`; `automatica`: no menor vão; `angulo`: `graus` anti-horário a partir do X do projeto.
 * Em `borda` e `viga`, `graus` é a reserva usada quando a referência some.
 */
export interface DirecaoArmaduraLaje {
  modo: 'automatica' | 'borda' | 'viga' | 'angulo';
  graus?: number;
  borda?: number;
  vigaId?: Id;
  /** Gira 90 graus em relação à referência (automática, borda ou viga). */
  perpendicular?: boolean;
}

/** Tipo de apoio de uma borda de laje dividida pelas vigas: no eixo da viga, na face de fora ou livre/em balanço. */
export type TipoApoioBordaLaje = 'eixo' | 'face' | 'livre';

/** Apoio de uma aresta do contorno externo de uma laje (alinhado ao índice `borda` de `Slab.boundary`). */
export interface ApoioBordaLaje {
  borda: number;
  tipo: TipoApoioBordaLaje;
  /** Viga de apoio quando `tipo` é `eixo` ou `face`; ausente em borda livre. */
  vigaId?: Id;
}

/**
 * Armadura superior sobre uma borda de laje apoiada em viga (opcional, aditivo). No apoio interno (`eixo`) o conjunto é
 * único para os dois painéis: os comprimentos são medidos a partir do eixo, `esquerdaM` para dentro deste painel e
 * `direitaM` para o painel vizinho. Na viga externa (`face`) `esquerdaM` entra no painel e a ponta dobra dentro da viga.
 */
export interface ArmaduraApoioLaje {
  /** Borda do contorno (índice em `boundary`) deste painel. */
  borda?: number;
  /** Viga de apoio; no apoio interno identifica o conjunto compartilhado pelos dois painéis. */
  vigaId?: Id;
  /** Laje do outro lado do apoio (opcional): item específico do trecho entre este painel e `vizinhoId`. */
  vizinhoId?: Id;
  bitolaMm: number;
  espacamentoCm: number;
  esquerdaM: number;
  direitaM: number;
  /** Comprimento da perna que desce dentro da viga (m); ausente = perna curta de 10 cm limitada pela viga. */
  pernaM?: number;
  camada?: number;
}

/** Armadura do painel em balanço (opcional, aditivo): principal superior com dobra na ponta livre + distribuição. */
export interface ArmaduraBalancoLaje {
  bitolaMm: number;
  espacamentoCm: number;
  /** Extensão dentro do painel vizinho, além do eixo da viga de apoio (m). */
  dentroPainelM: number;
  /** Dobra para baixo na ponta livre (m), limitada pela espessura e pelo cobrimento. */
  dobraPontaM: number;
  distBitolaMm: number;
  distEspacamentoCm: number;
  /** Comprimento da perna que desce dentro da viga no apoio rebaixado/terminado (m); ausente = 10 cm limitada pela viga. */
  pernaM?: number;
}

/**
 * Laje (Revit: Floor estrutural / ArchiCAD: Slab). Mesma lógica do piso (contorno + furos, topo na cota do nível mais
 * `heightOffset`, camadas descendo), com inclinação opcional da face superior e tipos próprios.
 */
export interface Slab {
  id: Id;
  /** Função da laje no edifício: piso, cobertura ou fundação (radier). Ausente = a do tipo ou inferida pela posição no modelo. */
  funcao?: FuncaoLaje;
  kind: 'slab';
  typeId: Id;
  levelId: Id;
  boundary: Vec2[];
  holes: Vec2[][];
  /** Origem do contorno quando criado por paredes/perímetro; ausente = estático (arquivo antigo). */
  outlineSource?: OutlineSource;
  /** Massa e nível de que veio o contorno (ficha D1); ausente em laje comum. */
  origemMassa?: OrigemMassa;
  heightOffset: number;
  slope: SlabSlope | null;
  mark: string;
  comments: string;
  order: number;
  /** Marca estrutural opcional da laje (ex.: LJ1), única por tipo de elemento. Ausente = sem marca estrutural. */
  marca?: string;
  /** Marca travada por edição manual: a renumeração nunca a altera e reserva o número. Ausente = falsa. */
  marcaFixa?: boolean;
  /** Armadura própria da laje (substitui a do tipo quando presente; `[]` = sem barras). Ausente = usa a do tipo. */
  armadura?: ArmaduraDef[];
  /** Recobrimento padrão próprio (mm) para as regras desta laje; substitui o do tipo quando presente. Ausente = usa a do tipo. */
  recobrimentoMm?: number;
  /** Sobrescrita manual da numeração das posições da tabela de ferros: chave da barra idêntica → número da posição (N). Aditivo. */
  armaduraPosicoes?: Record<string, number>;
  /** Direção da armadura principal. Ausente = eixos X e Y do projeto. Aditivo. */
  direcaoArmadura?: DirecaoArmaduraLaje;
  /** Propriedades (psets/quantities) lidas do IFC de origem; ausente em elemento nativo ou sem pset. */
  ifcProperties?: IfcProperty[];
  /** Pintura e arte por face do elemento. Ausente = materiais padrão das camadas. */
  facePaints?: FacePaintEntry[];
  /** Grupo de lançamento dos painéis criados pela divisão pelas vigas (opcional, aditivo). */
  grupoLancamento?: string;
  /** Apoio de cada borda do contorno externo, pelo índice da aresta em `boundary` (opcional, aditivo). */
  apoiosBorda?: ApoioBordaLaje[];
  /** Verdadeiro num painel em balanço criado pela divisão pelas vigas (opcional, aditivo). */
  balanco?: boolean;
  /** Contorno original do grupo de lançamento, para refazer a divisão quando uma viga muda (opcional, aditivo). */
  grupoContorno?: Vec2[];
  /** Furos do contorno original do grupo de lançamento (opcional, aditivo). */
  grupoFuros?: Vec2[][];
  /** Verdadeiro no painel cujo contorno foi editado à mão: sai do acompanhamento das vigas (opcional, aditivo). */
  contornoEditado?: boolean;
  /** Verdadeiro no painel resultante da união de painéis: avisa que herdou os dados do maior (opcional, aditivo). */
  avisoPainelUnido?: boolean;
  /** Verdadeiro quando o acompanhamento não achou solução válida e manteve os painéis como estavam (opcional, aditivo). */
  avisoAcompanhamento?: boolean;
  /** Armadura superior lançada sobre as bordas apoiadas em viga (opcional, aditivo). Ausente = ponto de partida editável. */
  armadurasApoio?: ArmaduraApoioLaje[];
  /** Armadura do painel em balanço (opcional, aditivo). Ausente = ponto de partida editável nos painéis em balanço. */
  armaduraBalanco?: ArmaduraBalancoLaje;
}

/** Tipo de forro: camadas do topo para baixo (estrutura, placa, acabamento visível). Mesmo papel do tipo de piso. */
export interface CeilingType {
  id: Id;
  name: string;
  code: string;
  description: string;
  layers: Layer[];
  /** Custo por metro quadrado (em reais), informativo. */
  cost: number;
  /** Hachura do corte e da elevação (D3). Sem valor, usa a hachura do material da camada. */
  hatch?: HatchKind;
}

/**
 * Forro (Revit: Ceiling). Contorno fechado em planta com furos. O topo do forro fica na cota do nível mais
 * `heightOffset` (padrão 2,60 m, o pé-direito) e as camadas descem a partir dele: a face inferior, visível, fica na
 * cota `heightOffset` menos a espessura total. Forro criado de ambiente (`roomId`) acompanha o contorno do ambiente
 * enquanto `roomLinked` não é falso (decisão 0023 §13, P-5); editar o contorno à mão ou mover o forro solta o vínculo.
 */
export interface Ceiling {
  id: Id;
  kind: 'ceiling';
  typeId: Id;
  levelId: Id;
  boundary: Vec2[];
  holes: Vec2[][];
  /** Ambiente de origem ("Forro no ambiente"); ausente ou null quando o forro foi desenhado livremente. */
  roomId?: Id | null;
  /** Falso quando o forro foi solto do ambiente (desvinculado, editado à mão ou movido). Ausente = acompanha (forros antigos). */
  roomLinked?: boolean;
  heightOffset: number;
  mark: string;
  comments: string;
  order: number;
  /** Propriedades (psets/quantities) lidas do IFC de origem; ausente em elemento nativo ou sem pset. */
  ifcProperties?: IfcProperty[];
}

/** Tipo de telhado: camadas do topo para baixo (telha, ripamento, estrutura), espessura medida na vertical. */
export interface RoofType {
  id: Id;
  name: string;
  code: string;
  description: string;
  layers: Layer[];
  cost: number;
}

export type RoofShape = 'shed' | 'gable' | 'hip' | 'free' | 'edges' | 'extrusion';

/** Corte das camadas no beiral (Revit: Rafter Cut): prumo (vertical) ou esquadro (perpendicular ao plano). */
export type RafterCut = 'plumb' | 'square';

/** Acabamentos do beiral: testeira (fascia), calha e forro de beiral. */
export interface RoofEave {
  fascia: boolean;
  /** Altura da testeira (m), medida na vertical a partir da face inferior do telhado no beiral. */
  fasciaHeight: number;
  gutter: boolean;
  soffit: boolean;
}

/** Perfil da extrusão (forma 'extrusion'): altura z da face superior em função de t, coordenada ao longo da transversal ao eixo. */
export interface RoofProfilePoint {
  t: number;
  z: number;
}

/**
 * Água de telhado definida pelo usuário (forma 'free'): polígono em planta e plano inclinado. A cota da face
 * superior em p é z0 + percent/100 × projeção de (p − origin) sobre `up` (direção de subida, unitária); z0 é relativa
 * à cota do beiral (nível + heightOffset do telhado).
 */
export interface RoofPlaneDef {
  polygon: Vec2[];
  origin: Vec2;
  up: Vec2;
  percent: number;
  z0: number;
}

/** Mansarda automática do telhado por contorno: duas faixas por água (ver `Roof.mansard`). */
export interface RoofMansard {
  /** Inclinação da faixa de baixo, junto ao beiral (% , em (0, 300]). */
  lowerPercent: number;
  /** Inclinação da faixa de cima (% , em (0, 300]). */
  upperPercent: number;
  /** Largura em planta da faixa de baixo (m), medida do beiral para dentro; > 0. */
  run: number;
}

/**
 * Telhado (Revit: Roof by footprint; ArchiCAD: Roof). `boundary` é o contorno do beiral em planta (já com o balanço);
 * a cota do beiral é o nível + `heightOffset`. As águas vêm da forma: 'shed' (uma água subindo na direção `dir`),
 * 'gable' (duas águas, cumeeira paralela a `dir` passando pelo meio do contorno), 'hip' (quatro águas ou mais:
 * a altura é `slopePercent` × distância à aresta mais próxima; contorno convexo) ou 'free' (águas em `planes`).
 */
export interface Roof {
  id: Id;
  kind: 'roof';
  typeId: Id;
  levelId: Id;
  boundary: Vec2[];
  holes: Vec2[][];
  heightOffset: number;
  shape: RoofShape;
  slopePercent: number;
  /** Direção unitária: subida da água ('shed') ou eixo da cumeeira ('gable'). Ignorada em 'hip' e 'free'. */
  dir: Vec2;
  planes: RoofPlaneDef[];
  /**
   * Forma 'edges' (Revit: telhado por contorno): uma entrada por aresta de `boundary` (aresta i vai de boundary[i] a
   * boundary[i+1]). Número = a aresta DEFINE inclinação (percentual, > 0: gera uma água); null = não define (empena
   * vertical). As águas e a cumeeira saem do esqueleto reto com pesos. Formas 'shed', 'gable' e 'hip' derivam deste
   * vetor; 'free' e 'extrusion' ignoram-no.
   */
  edgeSlopes: Array<number | null>;
  /** Balanço do beiral por aresta (m); mesmo comprimento de `boundary`. Com `footprint`, o beiral se refaz dele. */
  edgeOverhangs: number[];
  /**
   * Flecha do arco por aresta (m), como `Wall.sag`: distância do meio do arco à corda, positiva à esquerda de i → i+1.
   * Ausente ou 0 = aresta reta. O motor divide a aresta em trechos só por dentro, antes do esqueleto; o contorno gravado
   * em `boundary` continua sendo os vértices (cantos lógicos). Mesmo comprimento de `boundary` quando presente.
   */
  edgeSag?: number[];
  /**
   * Mansarda automática (só formas por contorno: 'edges', 'hip', 'gable', 'shed'): cada água se divide em duas faixas, a de
   * baixo, junto ao beiral, com `lowerPercent` até a distância `run` (m, em planta) do beiral, e a de cima com
   * `upperPercent`. Ausente = sem mansarda (sem migração). Com ela, as inclinações por aresta só dizem quais arestas têm
   * água (as sem inclinação continuam empenas); o percentual vem de `lowerPercent` e `upperPercent`.
   */
  mansard?: RoofMansard;
  /**
   * Pegada: contorno desenhado, sem balanço, de onde o beiral saiu (modos de contorno, retângulo e paredes). Com ela,
   * `boundary = eaveOutlinePerEdge(footprint, edgeOverhangs)`. Ausente em telhados antigos e depois de editar vértices
   * do beiral: então o `boundary` é o que vale.
   */
  footprint?: Vec2[];
  /** Forma 'extrusion': perfil (altura em função de t) extrudado ao longo de `dir` (t cresce na transversal à esquerda de dir). */
  profile: RoofProfilePoint[];
  /**
   * Inclinação por aresta de cada furo em `holes` (percentual > 0 gera água caindo para dentro do furo / pátio interno;
   * null, 0 ou ausente = abertura vertical sem inclinação, como claraboia).
   */
  holeSlopes?: Array<Array<number | null>>;
  /**
   * Fecha com testeira vertical os vãos de degrau (`steps` / `stepGaps`) onde águas adjacentes têm cotas diferentes
   * em cantos reentrantes entre beiral e empena. Padrão: false (aberto).
   */
  closeStepGaps?: boolean;
  /** Telhados do mesmo nível que se sobrepõem se unem: vale a maior cota (Revit: Join Roof). */
  joinOthers: boolean;
  rafterCut: RafterCut;
  eave: RoofEave;
  mark: string;
  comments: string;
  order: number;
}

/**
 * Linha do rótulo de ambiente, na ordem em que aparece no bloco. Compartilhada pela planta de piso, pela planta de
 * área e pelos cortes; a etiqueta da planta de área (`RoomTag`) pode sobrescrever os campos da vista.
 */
export type TagField = 'name' | 'number' | 'area' | 'category' | 'level' | 'perimeter' | 'volume' | 'custom';

/**
 * Ambiente (Revit: Room; ArchiCAD: Zone). Guardado por nível (como os pisos): `levelId` + um `point` interior em
 * planta. O contorno, a área e o volume são DERIVADOS pelo motor a partir do circuito de paredes que contém o ponto
 * (nunca gravados). Os acabamentos são textos livres por instância; `ceilingHeight` é o pé-direito (padrão de leitura:
 * `defaults.wallHeight`).
 */
export interface Room {
  id: Id;
  kind: 'room';
  levelId: Id;
  name: string;
  /** Número do ambiente (Revit: Number), como "101" ou "Sala 1"; texto livre. */
  number: string;
  /** Ponto interior em planta (m) usado para achar o circuito de paredes que define o ambiente. */
  point: Vec2;
  /**
   * Cruzamento das linhas de referência (Revit: Reference). Ausente = centroide do polígono resolvido.
   * Arrastar a referência NÃO muda `point` nem a área; só o desenho e a etiqueta.
   */
  referencePoint?: Vec2;
  /**
   * Posição do rótulo do ambiente, compartilhada por TODAS as vistas (planta de piso, planta de área, cortes).
   * Ausente = centro do ambiente. Arrastar o rótulo em qualquer vista grava aqui.
   */
  labelPosition?: Vec2;
  /** Rotação do rótulo em graus (sentido anti-horário). Ausente = 0. */
  labelRotation?: number;
  /** Chamada do rótulo: automática (liga ao sair do ambiente), nenhuma, reta, cotovelo ou cruzada. Ausente = automática. */
  labelLeader?: 'auto' | 'none' | 'straight' | 'kinked' | 'crossed';
  /** Campos do rótulo compartilhado por todas as vistas. Ausente = ['name']. A planta de área pode sobrescrever via RoomTag. */
  labelFields?: TagField[];
  /** Família (estilo/tipo) do rótulo do ambiente (`ProjectSettings.roomLabelFamilies`); ausente = a padrão do projeto. */
  labelFamilyId?: Id;
  /** Categoria do ambiente (Sala, Banho, Circulação…). Ausente = sem categoria. */
  categoryId?: Id;
  /** Percentual próprio da área construída (0 a 100), sobrepondo o da categoria. Ausente = o da categoria. */
  areaPercent?: number;
  /** Deslocamento da base em relação ao nível (m). Ausente = 0. */
  heightOffset?: number;
  /** Pé-direito (m). Ausente = `defaults.wallHeight` (leitura). */
  ceilingHeight?: number;
  floorFinish?: string;
  wallFinish?: string;
  ceilingFinish?: string;
  /** Cor do preenchimento na planta (#rrggbb). Ausente = padrão. */
  color?: string;
  /** Classe do piso antiderrapante marcado no ambiente (texto editável). Ausente ou vazio = piso comum. */
  pisoAntiderrapante?: string;
  /** Ordem de criação (desempate e ordenação nas tabelas). */
  order: number;
  /** Propriedades (psets/quantities) lidas do IFC de origem; ausente em elemento nativo ou sem pset. */
  ifcProperties?: IfcProperty[];
}

/**
 * Propriedade importada de um arquivo IFC (pset ou quantitativo). `name` é o nome da propriedade no arquivo; `value` já
 * vem convertido para texto, número ou booleano. Sempre opcional no modelo (arquivos antigos não têm).
 */
export interface IfcProperty {
  name: string;
  value: string | number | boolean;
  /** Conjunto de origem no IFC (`Pset_WallCommon`, `Qto_BeamBaseQuantities`...); ausente = conjunto do importador. */
  pset?: string;
}

/**
 * Objeto importado de outro programa (IFC) sem equivalente nativo: viga, pilar, escada, mobiliário, MEP, curtain wall...
 * Guarda a classe de origem, a malha triangular em coordenadas de mundo (m), o contorno em planta e as propriedades do IFC.
 * Entra no 3D, no DXF e nos quantitativos (volume/área por triângulos) e volta no IFC como `IfcBuildingElementProxy`.
 */
export type MeshPositions = Float32Array | readonly number[];
export type MeshIndices = Uint32Array | readonly number[];
export interface GenericMesh {
  positions: MeshPositions;
  indices: MeshIndices;
}

export interface Generic {
  id: Id;
  kind: 'generic';
  levelId: Id;
  name: string;
  /** Classe IFC de origem (`IFCBEAM`, `IFCSTAIR`...). */
  sourceClass: string;
  predefinedType?: string;
  objectType?: string;
  /**
   * Malha triangular em coordenadas de mundo: `positions` = x, y, z...; `indices` = triplas. Em memória fica em
   * `Float32Array`/`Uint32Array` (4x menos RAM que `number[]`); arquivos antigos e testes ainda podem trazer arrays
   * comuns (`migrateProject` normaliza). No arquivo salvo continua sendo array JSON (ver `serializeProject`).
   * Precisão Float32: ~0,1 mm a 1 km da origem; para coordenadas na casa de centenas de km (UTM) a resolução cai
   * para centímetros (limitação conhecida, sem origem local por elemento para não mudar o esquema).
   */
  mesh: GenericMesh;
  /** Contorno em planta (hull da malha) para as vistas 2D; ausente = sem desenho em planta. */
  outline?: Vec2[];
  color?: string;
  /** Opacidade 0..1 vinda do `IfcSurfaceStyleRendering` (vidro); ausente = 1. */
  opacity?: number;
  order: number;
  /** Propriedades (psets/quantities) lidas do IFC de origem; ausente quando o objeto não tem pset. */
  ifcProperties?: IfcProperty[];
}

/**
 * Motivo pelo qual um objeto genérico (DirectShape) não pode entrar no modelo, ou `null` se está válido.
 * Usado pela escrita de plugins (`addGeneric`/`updateGeneric`) e por `validateProject`. Aceita malhas em array
 * comum (JSON) e em `Float32Array`/`Uint32Array` (modelo em memória).
 */
export function genericIssue(g: unknown, levels: readonly { id: string }[]): string | null {
  if (typeof g !== 'object' || g === null || Array.isArray(g)) return 'Objeto genérico inválido.';
  const x = g as Partial<Generic> & Record<string, unknown>;
  if (x.kind !== 'generic') return 'Objeto genérico precisa de kind "generic".';
  if (typeof x.id !== 'string' || x.id.length === 0) return 'Objeto genérico sem id.';
  if (typeof x.levelId !== 'string' || !levels.some((l) => l.id === x.levelId)) return `Nível do objeto genérico inexistente: ${String(x.levelId)}.`;
  if (typeof x.name !== 'string' || x.name.trim() === '') return 'Nome do objeto genérico inválido.';
  if (typeof x.sourceClass !== 'string' || x.sourceClass.trim() === '') return 'Classe IFC (sourceClass) do objeto genérico inválida.';
  if (x.predefinedType !== undefined && typeof x.predefinedType !== 'string') return 'predefinedType do objeto genérico inválido.';
  if (x.objectType !== undefined && typeof x.objectType !== 'string') return 'objectType do objeto genérico inválido.';
  if (x.color !== undefined && (typeof x.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(x.color))) return 'Cor do objeto genérico inválida (use #rrggbb).';
  if (x.opacity !== undefined && !(typeof x.opacity === 'number' && Number.isFinite(x.opacity) && x.opacity >= 0 && x.opacity <= 1)) {
    return 'Opacidade do objeto genérico deve estar entre 0 e 1.';
  }
  if (x.outline !== undefined) {
    if (!Array.isArray(x.outline) || x.outline.length < 3) return 'Contorno do objeto genérico inválido (ao menos 3 pontos).';
    for (const p of x.outline) {
      if (typeof p !== 'object' || p === null || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return 'Contorno do objeto genérico com ponto inválido.';
    }
  }
  if (x.ifcProperties !== undefined) {
    if (!Array.isArray(x.ifcProperties)) return 'Propriedades IFC do objeto genérico inválidas.';
    for (const prop of x.ifcProperties) {
      if (typeof prop !== 'object' || prop === null || Array.isArray(prop)) return 'Propriedade IFC do objeto genérico inválida.';
      const q = prop as { name?: unknown; value?: unknown; pset?: unknown };
      if (typeof q.name !== 'string' || q.name.length === 0) return 'Propriedade IFC sem nome.';
      const okValue = typeof q.value === 'string' || typeof q.value === 'boolean' || (typeof q.value === 'number' && Number.isFinite(q.value));
      if (!okValue) return 'Propriedade IFC com valor inválido.';
      if (q.pset !== undefined && typeof q.pset !== 'string') return 'Propriedade IFC com pset inválido.';
    }
  }
  const mesh = x.mesh;
  if (typeof mesh !== 'object' || mesh === null || Array.isArray(mesh)) return 'Malha do objeto genérico ausente.';
  const positions = (mesh as { positions?: unknown }).positions;
  const indices = (mesh as { indices?: unknown }).indices;
  const isNumbers = (v: unknown): v is Float32Array | Uint32Array | readonly number[] =>
    Array.isArray(v) || v instanceof Float32Array || v instanceof Uint32Array;
  if (!isNumbers(positions) || !isNumbers(indices)) return 'Malha do objeto genérico inválida (positions/indices).';
  if (positions.length === 0 || positions.length % 3 !== 0) return 'Malha do objeto genérico: positions deve ter múltiplo de 3 números.';
  if (indices.length === 0 || indices.length % 3 !== 0) return 'Malha do objeto genérico: indices deve ter múltiplo de 3 números.';
  for (let i = 0; i < positions.length; i++) {
    if (typeof positions[i] !== 'number' || !Number.isFinite(positions[i]!)) return 'Malha do objeto genérico com coordenada não finita em positions.';
  }
  const vertices = positions.length / 3;
  for (let i = 0; i < indices.length; i++) {
    const v = indices[i]!;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v >= vertices) return 'Malha do objeto genérico com índice inválido em indices.';
  }
  if (x.order !== undefined && !(Number.isInteger(x.order) && x.order >= 0)) return 'Ordem do objeto genérico inválida.';
  return null;
}

export type Element = Wall | Opening | Floor | Slab | Ceiling | Roof | Stair | Ramp | GuardaCorpo | Brise | Mass | Terrain | TerrainRegion | Lot | Room | Generic | CadDrawing | Column | Beam | Footing | Pile | Component | Furniture | Pool | Planta | Espalhamento | Trepadeira;

/** Face de uma parede onde uma peça pode estar embutida (a face da esquerda de a→b, ou a da direita). */
export type LadoDaFaceHospedeira = 'esquerda' | 'direita';
/** Face de uma laje ou forro onde uma peça pode estar presa (a de cima, ou a de baixo/visível). */
export type FaceDaPlacaHospedeira = 'cima' | 'baixo';

/** Peça hospedada numa parede reta e vertical: acompanha a face quando o hospedeiro é transformado. */
export interface HospedeiroDePecaParede {
  tipo: 'parede';
  id: Id;
  lado: LadoDaFaceHospedeira;
  /** Distância (m) do centro da peça ao início `a` da parede, medida no eixo a→b. */
  aoLongo: number;
  /** Profundidade (mm) de embutir a partir da face; 0 = frente rente à face. */
  profundidadeMm: number;
}

/** Peça hospedada numa laje ou forro: mantém a posição no plano e acompanha a cota da face do hospedeiro. */
export interface HospedeiroDePecaPlaca {
  tipo: 'laje' | 'forro';
  id: Id;
  face: FaceDaPlacaHospedeira;
  /** Posição (m) da origem da peça no plano, no mundo. */
  x: number;
  y: number;
  /** Rotação (rad) da peça no plano. */
  rotacao: number;
  /** Profundidade (mm) para dentro do hospedeiro a partir da face; 0 = peça rente à face. */
  profundidadeMm: number;
}

/** Peça hospedada numa abertura (porta): acima do vão ou na folha, acompanha a porta quando ela embaralha/muda de vão. */
export interface HospedeiroDePecaAbertura {
  tipo: 'abertura';
  id: Id;
  lado: LadoDaFaceHospedeira;
  /** 'sobre' = acima da verga (montagem sobre porta); 'folha' = na folha, quando não cabe sob o teto. */
  posicao: 'sobre' | 'folha';
  /** Deslocamento (m) ao longo da parede a partir do centro do vão; 0 = centralizada. */
  deslocamentoAoLongo: number;
  /** Profundidade (mm) de embutir a partir da face; negativa afasta na frente da face (placa). */
  profundidadeMm: number;
}

/** Peça hospedada num componente (equipamento): guarda o deslocamento relativo no sistema local do hospedeiro. */
export interface HospedeiroDePecaComponente {
  tipo: 'componente';
  id: Id;
  /** Deslocamento (m) da origem do componente hospedeiro até a origem da placa, no sistema local do hospedeiro. */
  dx: number;
  dy: number;
  /** Diferença de rotação (rad) entre a peça e o hospedeiro. */
  dRotacao: number;
  /** Cota relativa (m) da peça em relação à do hospedeiro. */
  dz: number;
}

/** Vínculo de hospedagem de uma peça (0.2.9, campo aditivo): parede, laje/forro, abertura ou componente que ela acompanha. */
export type HospedeiroDePeca = HospedeiroDePecaParede | HospedeiroDePecaPlaca | HospedeiroDePecaAbertura | HospedeiroDePecaComponente;

/**
 * Instância de um componente (móvel, louça, equipamento) no projeto (ADR 0049). Aponta para uma família do projeto
 * (`Project.componentFamilies`); a geometria sai da resolução da família, nunca é gravada aqui. Mundo = `R(rotation) · E · local + (x, y)`,
 * com `E` espelhando o eixo X local quando `mirrored`; o local está em metros com origem no canto mínimo da família.
 */
export interface Component {
  id: Id;
  kind: 'component';
  familyId: Id;
  /** Tipo da família; `null` = padrão da família. */
  typeId: Id | null;
  levelId: Id;
  order: number;
  /** Posição no plano (m), deslocamento sobre o nível (m) e rotação anti-horária (rad). */
  x: number;
  y: number;
  z: number;
  rotation: number;
  mirrored: boolean;
  /** Valores de parâmetros desta instância (mm), sobre o tipo. */
  values?: Record<string, number | string | boolean>;
  mark: string;
  /** Conjunto ou fila a que o componente pertence (`Project.componentGroups`); ausente = solto. Um componente está em no máximo um. */
  groupId?: Id;
  /** Dispositivo elétrico (tomada, interruptor...) que está DENTRO desta caixa (instância de família de caixa); ausente = solto (ficha M00). */
  caixaId?: Id;
  /**
   * Peça elétrica nova com a caixa de embutir embutida como parte dela (tomada/interruptor com caixa, ficha
   * elet-caixa-encaixe): insere um elemento só e a lista de materiais conta a caixa junto da peça. Campo aditivo, sem bump
   * de esquema; ausente nos projetos antigos com peça e caixa separadas.
   */
  caixaEmbutida?: boolean;
  /**
   * Liga/desliga a luz DESTA instância (só tem efeito na família com bloco `luz`); ausente = acesa (ficha W67).
   * Campo aditivo, sem bump de esquema.
   */
  lightOn?: boolean;
  /** Dimmer da luz da instância, 0..1 (0 = apagada, 1 = fluxo da família); ausente = 1. Aditivo, sem bump de esquema. */
  lightDimmer?: number;
  /**
   * Sobreposições de material por slot (`docs/render/MATERIAL-UNICO.md §4`), só no render. Slot `c:<material do grupo>`
   * (`comp_corpo`, `comp_nogueira`…); ausente = nenhuma. Campo aditivo, sem bump de esquema.
   */
  sobreposicoes?: SobreposicoesDe;
  /**
   * Inclinação 3D (rad), ADR 0061 §D6: `inclinacao = [inclinação, giro]` e
   * `mundo = Rz(rotation) · E · Ry(inclinação) · Rz(giro) · local + (x, y, z)`: o `giro` roda a peça em torno do PRÓPRIO eixo Z
   * local (duto retangular), a `inclinação` a inclina para +X local (0 = vertical, π/2 = deitada). Ausente = `[0, 0]`
   * (comportamento de sempre). Tubo com caimento e peça inclinada usam este campo.
   */
  inclinacao?: [number, number];
  /** Conexões desta instância por id de ligação da família (MEP); simétricas com a outra ponta. Ausente = nenhuma. */
  ligacoes?: Record<string, ConexaoComponente>;
  /** Módulos DIN montados no quadro (disjuntores, DR, DPS e geral), na ordem dos trilhos; ausente = nenhum. Aditivo. */
  modulos?: ModuloQuadro[];
  /** Trilhos configuráveis do quadro (ficha elet-quadro-trilhos); ausente = trilhos padrão derivados de modulosDIN. Aditivo. */
  trilhosQuadro?: TrilhoQuadro[];
  /** Barramentos de neutro, terra e fase da instância (ficha elet-quadro-trilhos); ausente = nenhum. Aditivo. */
  barramentosQuadro?: BarramentoQuadro[];
  /** Ligações internas (fiação do quadro) entre pontos nomeados; ausente = nenhuma. Aditivo. */
  ligacoesQuadro?: LigacaoInternaQuadro[];
  /** Fios físicos do quadro (ficha elet-quadro-fiacao): lista persistente com pontas, função, seção, cor, ponteira e overrides. Aditivo. */
  fiosQuadro?: import('./quadroFiacao.ts').FioQuadro[];
  /** Alias de leitura de `fiosQuadro` (lista `fios` da ficha). Aditivo. */
  fios?: import('./quadroFiacao.ts').FioQuadro[];
  /** Configuração editável da fiação (cores por função, tabela de ponteiras e parâmetros do roteador). Aditivo. */
  configFiacaoQuadro?: import('./quadroFiacao.ts').ConfigFiacaoQuadro;
  /** Barramentos pente configuráveis por trilho; ausente = pente cobrindo o trilho inteiro. Aditivo. */
  pentesQuadro?: PenteQuadro[];
  /** Cores dos condutores por função (fase/neutro/terra); ausente = padrões. Aditivo. */
  coresLigacoesQuadro?: CoresLigacoesQuadro;
  /** Chegada do medidor no quadro (lado, fases e bitolas); ausente = deduzida dos circuitos. Aditivo. */
  chegadaQuadro?: import('./quadroChegada.ts').ChegadaQuadro;
  /**
   * Peça hospedada numa parede, laje ou forro (0.2.9, campo aditivo, sem bump de esquema): a posição vem do hospedeiro e a
   * peça acompanha quando ele é movido, engrossado/afinado, dividido ou aparado. Ausente = peça solta.
   */
  hospedeiro?: HospedeiroDePeca;
  /**
   * Topo ligado a um nível (0.2.9, campo aditivo, sem bump de esquema), quando a família declara `restricaoTopo`:
   * ausente ou `null` usa o nível imediatamente acima (como escadas e rampas); a altura acompanha a cota do nível.
   */
  topLevelId?: Id | null;
  /** Folga (m) acima do nível de topo; ausente usa a folga da família (`RestricaoTopoFamilia.offsetPadraoMm`). */
  topOffset?: number;
  /** Recorta lajes, pisos, forros e telhados atravessados pela abertura vertical da família. Ausente = sim. */
  cutHost?: boolean;
  /** Posição da chamada numerada do item na planta (m, no plano do nível; placas e itens do preventivo); ausente = automática. Aditivo. */
  chamadaPlaca?: Vec2;
  /** Propriedades IFC de origem preservadas no componente importado (aditivo, opcional). */
  ifcProperties?: IfcProperty[];
}

/** União entre módulos de um conjunto: o que o encaixe faz nas faces em contato. */
export type RegraUniao = 'lateral-compartilhada' | 'alinhar-topo' | 'alinhar-frente';

/**
 * Conjunto de componentes que se movem, giram e copiam juntos (Promob: módulos unidos). Com `linha` é uma FILA: os módulos ficam
 * lado a lado ao longo da linha-base no plano, na ordem de `membros`, de `linha.a` para `linha.b` (metros).
 * Fica em `Project.componentGroups`, fora de `elements`; os membros guardam o `groupId`.
 */
export interface ComponentGroup {
  id: Id;
  nome: string;
  levelId: Id;
  /** Ids dos componentes, na ordem ao longo da fila (conjunto livre: ordem de inclusão). */
  membros: Id[];
  linha?: { a: Vec2; b: Vec2; /** Parede de apoio, quando a fila foi montada contra uma. */ paredeId?: Id | null };
  regras?: RegraUniao[];
}


export interface ProjectDefaults {
  wallTypeId: Id;
  doorTypeId: Id;
  windowTypeId: Id;
  wallHeight: number;
}

/** Nível de detalhe da planta: grosseiro (um contorno por cluster), médio (atual) e fino (linhas e hachura sempre). */
export type DetailLevel = 'coarse' | 'medium' | 'fine';

export interface ProjectSettings {
  /** Distância (m) em que extremidades de paredes e pontos sobre outra parede contam como unidos. */
  joinTolerance: number;
  /** Mostra o código do tipo de cada parede na planta. */
  showTags: boolean;
  /** Sobreposição de depuração: tipo e ordem de cada junção na planta. */
  debugJoins: boolean;
  detail: DetailLevel;
  /**
   * Elevações automáticas: cria as quatro elevações quando surge o primeiro elemento do edifício e mantém as marcadas
   * como `auto` enquadrando o modelo todo. Ausente = ligado; `false` desliga a criação e o acompanhamento.
   */
  autoElevations?: boolean;
  /** Folha de lajes com cortes locais de balanço, rebaixo e espessura (ausente = só plantas). */
  cortesDeLaje?: boolean;
  /** Tipos de abertura favoritos (ArchiCAD: Favorites), na ordem em que aparecem no seletor. Ausente = nenhum. */
  favoriteOpeningTypes?: Id[];
  /** Medidas iniciais por espécie de vegetação ("Editar tipo"); ausente = as do catálogo. Vale para as próximas plantas. */
  medidasVegetacao?: Record<string, MedidaEspecie>;
  /** Convenção da linha de abertura (ausente = vértice no lado do trinco, tracejada ao abrir para o observador). */
  openingLine?: OpeningLineConvention;
  /** Mostra o código do tipo de cada porta e janela na planta (Revit: Tag on Placement). Ausente = não mostra. */
  showOpeningTags?: boolean;
  /** Referências das cotas dinâmicas (ausente = padrões de `dimensionSettingsOf`). */
  dimensions?: DimensionSettings;
  /** Estilo GLOBAL das cotas (ausente = DEFAULT_DIMENSION_STYLE; campos ausentes caem no padrão). */
  dimensionStyle?: Partial<DimensionStyle>;
  /** Famílias de cotas nomeadas (ausente = só a família implícita `Padrão`, que é o estilo global). */
  dimensionFamilies?: DimensionFamily[];
  /** Família usada nas cotas novas (ausente = a primeira da lista, ou `Padrão`). */
  defaultDimensionFamilyId?: Id;
  /** Famílias de etiqueta nomeadas (ausente = as predefinidas). */
  tagFamilies?: TagFamily[];
  /** Família usada nas etiquetas novas (ausente = a primeira da lista). */
  defaultTagFamilyId?: Id;
  /** Famílias (estilos/tipos) do rótulo de ambiente (`rooms.ts`). Ausente = as predefinidas. */
  roomLabelFamilies?: RoomLabelFamily[];
  /** Família usada pelos rótulos de ambiente novos/sem família própria. Ausente = a primeira da lista. */
  defaultRoomLabelFamilyId?: Id;
  /** Famílias de texto, cota de elevação/coordenada, nuvem de revisão e seta norte. */
  textFamilies?: TextFamily[];
  defaultTextFamilyId?: Id;
  spotFamilies?: SpotFamily[];
  defaultSpotElevationFamilyId?: Id;
  defaultSpotCoordinateFamilyId?: Id;
  revisionCloudFamilies?: RevisionCloudFamily[];
  defaultRevisionCloudFamilyId?: Id;
  northArrowFamilies?: NorthArrowFamily[];
  defaultNorthArrowFamilyId?: Id;
  /** Famílias do texto do terreno (rótulo de curva e cota de ponto) e do lote (linha de propriedade e texto dos lados). */
  terrainTextFamilies?: TerrainTextFamily[];
  defaultTerrainContourFamilyId?: Id;
  defaultTerrainSpotFamilyId?: Id;
  /** Tipos de terreno (superfície, solo, curvas, rótulo automático). Ausente = os padrões; `Terrain.tipoId` os referencia. */
  terrainTypes?: TerrainType[];
  defaultTerrainTypeId?: Id;
  lotFamilies?: LotFamily[];
  defaultLotFamilyId?: Id;
  /** Ponto Base do Projeto (origem local em metros). */
  projectBasePoint?: { x: number; y: number; z: number };
  /** Ponto de Levantamento topográfico (origem georreferenciada e Norte Verdadeiro em graus). */
  surveyPoint?: { x: number; y: number; z: number; trueNorthDeg?: number };
  /** Numera sozinho a marca (P01, J01…) de porta e janela ao inseri-las. Ausente = liga. */
  autoMarks?: boolean;
  /** Unidades do projeto (ausente = padrões de `defaultUnits()`). */
  units?: UnitsSettings;
    /** Perfil de norma do guarda-corpo do projeto (ausente = `perfil_br`). Só gera avisos. */
  normaGuardaCorpoId?: Id;
  /** Etiquetas MEP da planta (ficha F8): cada categoria liga e desliga; ausente = tudo desligado. Aditivo, sem bump de SCHEMA_VERSION. */
  etiquetasMep?: Partial<EtiquetasMep>;
  /** Conjunto de símbolos ativo do projeto; ausente = o padrão do programa. Aditivo, sem bump de SCHEMA_VERSION. */
  conjuntoSimbolosId?: Id;
}

/** Direção de uma elevação gerada automaticamente. A identidade fica no papel, não no nome editável. */
export type SectionRole = 'north' | 'south' | 'east' | 'west';

/** Onde a marca de corte/elevação aparece ao longo da linha. */
export type SectionMarkPlacement = 'both' | 'start' | 'end' | 'middle';

/** Traço da linha de corte/elevação. Ausente = traço-ponto no corte e contínuo na elevação. */
export type SectionMarkLineStyle = 'dash-dot' | 'continuous' | 'dashed';

/**
 * Aparência da marca de corte/elevação em planta. Tudo opcional: sem o campo valem os padrões do Hestia, e
 * arquivos antigos continuam válidos sem migração. As medidas são em mm de papel.
 */
export interface SectionMarkStyle {
  visible?: boolean;
  placement?: SectionMarkPlacement;
  showArrow?: boolean;
  showLabel?: boolean;
  lineStyle?: SectionMarkLineStyle;
  /** Comprimento da seta, em mm de papel. */
  arrowMm?: number;
  /** Altura do rótulo, em mm de papel. */
  textMm?: number;
  /** Deslocamento do rótulo em relação à ponta: x ao longo da linha, y para o lado de visão. */
  labelOffsetMm?: Vec2;
}

/** Extremidade de corte/elevação presa à extremidade de uma parede (some a parede, vale o ponto guardado). */
export interface SectionRef {
  wallId: Id;
  end: 'a' | 'b';
}

/** Tipo de vista de corte/elevação ou detalhe horizontal de pilar (aditivo, sem bump de esquema). */
export type SectionViewKind = 'section' | 'elevation' | 'columnSection';

/** Vista de corte ou elevação: linha em planta + profundidade visível; o observador olha para a esquerda de a→b. */
export interface SectionView {
  id: Id;
  name: string;
  kind: SectionViewKind;
  a: Vec2;
  b: Vec2;
  depth: number;
  /**
   * Seção horizontal de pilar (`kind === 'columnSection'`): pilar detalhado. Campos opcionais e aditivos; ausentes nos
   * arquivos antigos e nas vistas de corte/elevação.
   */
  columnId?: Id;
  /** Seção horizontal de pilar: cota de corte relativa à base do pilar (m); ausente = meio da altura. */
  cutOffsetM?: number;
  /**
   * Vértices intermediários da linha segmentada em planta, do primeiro salto até o último (sem repetir `a`/`b`).
   * Ausente ou vazio = linha reta a→b, como nos projetos antigos. Cada trecho corta no seu próprio plano e a vista
   * junta os trechos ao longo do eixo do corte.
   */
  vertices?: Vec2[];
  /** Identificação curta da marca (ex.: "A"). Ausente = usa `name`. */
  number?: string;
  /** Título completo para a prancha (ex.: "Corte AA — Escada"). Ausente = usa `name`. */
  title?: string;
  /** Texto da marca em planta. Ausente = usa `number` ou `name`. */
  label?: string;
  /** Aparência da marca; ausente = padrão. */
  mark?: SectionMarkStyle;
  /** Extremidades associadas a paredes; ausente = pontos livres. */
  refs?: { a?: SectionRef; b?: SectionRef };
  /** Papel de uma elevação gerada automaticamente; ausente em vistas antigas e em cortes. */
  role?: SectionRole;
  /**
   * Elevação automática: acompanha a extensão do edifício (4 m além do elemento mais externo, ver `autoElevations`).
   * Ausente = manual (vistas antigas e as editadas à mão). Mover, editar as pontas ou a profundidade remove a marca.
   */
  auto?: true;
  /** Elementos/categorias ocultos nesta vista de corte/elevação (Hide in View). */
  hidden?: ViewHidden;
  /** Filtro de sistemas desta vista de corte/elevação (ficha M60); ausente = todos os sistemas normais. */
  sistemas?: FiltroSistemasVista;
  /** Conjunto de símbolos desta vista; ausente = o do projeto. Aditivo, sem bump de SCHEMA_VERSION. */
  conjuntoSimbolosId?: Id;
  /** Cotas, textos e detalhes pertencentes só a esta vista de corte/elevação. */
  annotations?: SectionAnnotations;
  /**
   * Disciplina de trabalho da vista (como `Level.discipline` na planta padrão e `PlanView.discipline` nas demais).
   * Ausente = Arquitetura, o desenho de sempre; não muda `SCHEMA_VERSION` porque é aditivo.
   */
  discipline?: import('./planView.ts').Discipline;
  /**
   * Vista de origem de uma DEPENDENTE (Revit: dependent view): a geometria (linha, profundidade, referências e
   * extensões das linhas de nível) vem da origem; a dependente só guarda disciplina, ocultação e anotações próprias.
   * Ausente = vista independente. Sem correntes: a origem não pode ser ela mesma dependente.
   */
  dependentOf?: Id;
  /**
   * Extensões 2D das linhas de nível nesta vista, em coordenadas `t` da linha do corte (0 = início a→b).
   * Ausente = a linha do nível atravessa a vista inteira, como antes.
   */
  levelExtents?: Record<Id, { a: number; b: number }>;
  /**
   * Cabeça e texto da linha de nível nesta vista (quebra/cotovelo e posição livre), por nível. `dx`/`dy` (m) deslocam a
   * cabeça em relação à ponta da linha, em `t` e `z`: `dy` ≠ 0 faz a linha dobrar até ela (a quebra) e o texto pode ficar
   * acima ou abaixo da linha. Ausente = cabeça na ponta, sem quebra, como antes (sem versão nova de esquema: é aditivo).
   */
  levelHeads?: Record<Id, { dx: number; dy: number }>;
  /** Deslocamento vertical do texto do nível nesta vista (mm de papel); ausente = 0. Campo aditivo, opcional. */
  levelLabelLiftMm?: Partial<Record<Id, number>>;
  /** Perfil "Estilo de detalhamento" desta vista (aditivo, opcional; ligado por padrão em vista de armadura). */
  estiloDetalhamento?: EstiloDetalhamentoConfig;
}

/** Vista alvo de uma ocultação permanente (Hide in View). */
export type ViewHiddenTarget =
  | { kind: 'plan'; levelId: Id }
  | { kind: 'roof'; levelId: Id }
  | { kind: 'area'; planId: Id }
  /** Planta ADICIONAL de piso (decisão 0060): grava em `PlanView.hidden`; a planta padrão é `{ kind: 'plan' }`. */
  | { kind: 'planView'; planId: Id }
  | { kind: 'section'; viewId: Id }
  /** Vista 3D salva (`Project.view3dViews`): grava em `View3DView.settings.hidden`; a padrão é `{ kind: '3d' }`. */
  | { kind: 'view3d'; viewId: Id }
  | { kind: '3d' };

export interface Project {
  schemaVersion: number;
  name: string;
  /** Nome do cliente informado ao criar o projeto (opcional e aditivo; ausente em arquivos antigos). */
  client?: string;
  /** Idioma do projeto (textos padrão das famílias e das placas); ausente em arquivo antigo = português. */
  lang?: Lang;
  levels: Level[];
  materials: Record<Id, Material>;
  wallTypes: Record<Id, WallType>;
  floorTypes: Record<Id, FloorType>;
  slabTypes: Record<Id, SlabType>;
  /** Tipos de forro (decisão 0021). Ausente em arquivo antigo: a migração 17 → 18 preenche os padrões. */
  ceilingTypes: Record<Id, CeilingType>;
  roofTypes: Record<Id, RoofType>;
  /** Tipos de escada (Revit: Stair Type). Mesmo papel dos demais mapas de tipos. */
  stairTypes: Record<Id, StairType>;
  /** Tipos de rampa (Revit: Ramp Type). Mesmo papel dos demais mapas de tipos. */
  rampTypes: Record<Id, RampType>;
  /** Tipos de piscina (0.2.9). Ausente em arquivo antigo: os tipos prontos valem por leitura, sem mudar o esquema. */
  poolTypes?: Record<Id, PoolType>;
  /** Tipos de guarda-corpo e corrimão (decisão 0055). Mesmo papel dos demais mapas de tipos; a migração 23 → 24 semeia os iniciais. */
  tiposGuardaCorpo: Record<Id, TipoGuardaCorpo>;
  /** Tipos de brise/painel de ripas (0.2.9). Ausente em arquivo antigo: os tipos prontos valem por leitura, sem mudar o esquema. */
  tiposBrise?: Record<Id, TipoBrise>;
  /** Vento da cena (0.3.0): velocidade e direção, lidos pelo render e pela vista 3D. Ausente em arquivo antigo = padrão, sem mudar o esquema. */
  vento?: VentoCena;
  openingTypes: Record<Id, OpeningType>;
  /** Famílias de componentes do projeto (ADR 0049), por id; ausente = nenhuma. As instâncias (`Component`) apontam para elas. */
  componentFamilies?: Record<Id, Familia>;
  /** Conjuntos de símbolos 2D do escritório (0.2.9); ausente = só o padrão do programa. Aditivo, sem bump de SCHEMA_VERSION. */
  conjuntosSimbolos?: ConjuntoSimbolos[];
  /** Conjuntos e filas de componentes (modelagem fluida), por id; ausente = nenhum. */
  componentGroups?: Record<Id, ComponentGroup>;
  /** Sistemas de MEP (redes) por id (ADR 0061 §D6); ausente = nenhum. */
  sistemasMep?: Record<Id, SistemaMep>;
  /** Circuitos elétricos por id (ficha C4); ausente = nenhum. Aditivo e opcional: `SCHEMA_VERSION` não mudou (ver ESTADO). */
  circuitosEletricos?: Record<Id, CircuitoEletrico>;
  /** Nomes dos quadros de distribuição, pelo id do componente (ficha C4); ausente = nomes automáticos. */
  quadrosEletricos?: Record<Id, QuadroEletrico>;
  /** Edições do usuário sobre os tipos de tubulação, por id do tipo (ficha M00); ausente = os tipos padrão. */
  tiposTubulacaoEdicoes?: Record<string, EdicaoTipoTubulacao>;
  /** Notas de projeto editadas, por chave (ficha M00); ausente = os valores padrão, marcados "conferir". */
  notasProjeto?: Record<string, NotaProjetoEditada>;
  /** Comandos de iluminação (interruptor liga luminárias), por id (ficha M00); ausente = nenhum. */
  comandosEletricos?: Record<Id, ComandoEletrico>;
  /** Chaves das sugestões de "próximo passo" que o usuário ignorou (ficha M00); ausente = nenhuma. */
  proximoPassoIgnorados?: string[];
  /** Tabelas do dimensionamento básico editadas e escolhas manuais por circuito (ficha M00); ausente = padrão e sugestão. */
  dimensionamentoEletrico?: DimensionamentoEletrico;
  /** Rotas de fuga desenhadas pelo usuário, por id (ficha M00); ausente = nenhuma. */
  rotasFuga?: Record<Id, RotaFuga>;
  /** Especificações do preventivo editáveis por equipamento (0.3.0); ausente = os padrões do idioma. */
  preventivoEspecificacoes?: EspecificacoesPreventivo;
  /** Notas gerais do preventivo editadas (0.3.0); ausente = os padrões do idioma; lista vazia = quadro sem notas. */
  preventivoNotasGerais?: string[];
  /** Catálogo de marcenaria (chapas, fitas, ferragens) do projeto; ausente = o catálogo padrão. */
  catalog?: Catalogo;
  /** Presets de perfil das esquadrias (editáveis); a migração 19 → 20 semeia os iniciais. Ausente = os iniciais por leitura. */
  openingProfiles?: Record<Id, ProfilePreset>;
  /** Perfis de norma do guarda-corpo (decisão 0055 §4.3). Ausente = os presets por leitura; a primeira escrita grava o conjunto. */
  perfisNorma?: Record<Id, PerfilNorma>;
  /** Tipos de montante da parede cortina (decisão 0056, §4.5). Ausente = os padrões por leitura (`mullionTypesOf`); a primeira escrita grava o conjunto completo. */
  mullionTypes?: Record<Id, MullionType>;
  /** Tipos de painel da parede cortina (decisão 0056, §4.5). Mesmo regime de `mullionTypes` (`curtainPanelTypesOf`). */
  curtainPanelTypes?: Record<Id, CurtainPanelType>;
  /** Catálogo de tipos de pilar (decisão estrutural). */
  columnTypes?: Record<Id, ColumnType>;
  /** Catálogo de tipos de viga (decisão estrutural). */
  beamTypes?: Record<Id, BeamType>;
  /** Catálogo de tipos de sapata/bloco de fundação (decisão estrutural). */
  footingTypes?: Record<Id, FootingType>;
  /** Catálogo opcional de tipos reutilizáveis de estaca (blocos sob estaca). Ausente = padrões em memória. */
  pileTypes?: Record<Id, PileType>;
  elements: Record<Id, Element>;
  /** Deslocamento para a coordenada real, altitude da cota zero e norte verdadeiro (A.3). Ausente = tudo zero. */
  localizacao?: Localizacao;
  /**
   * Vínculos de andar-tipo criados pelo "Colar alinhado aos níveis selecionados" com a opção
   * "Manter cópias vinculadas". Ausente = nenhum vínculo (arquivos anteriores à versão 23).
   */
  copyLinks?: CopyLink[];
  nextOrder: number;
  defaults: ProjectDefaults;
  settings: ProjectSettings;
  /**
   * Escalas iniciais dos desenhos de detalhamento estrutural, por tipo de desenho (elevação, corte, barras
   * desdobradas, ganchos e planta). OPCIONAL e aditivo: ausente = as escalas de sempre, sem mudar arquivo antigo.
   */
  detalhamentoEscalas?: EscalasDetalhamento;
  /**
   * Escalas próprias de cada peça do detalhamento (sobrepõem o padrão do projeto). OPCIONAL e aditivo: ausente = usa o
   * projeto. `desenhos` guarda a escala de um desenho específico da peça (id do bloco); ausente = a do tipo.
   */
  detalhamentoEscalasPorElemento?: Record<Id, EscalaDetalhamentoPeca>;
  /** Cortes e elevações do projeto (aparecem na árvore de vistas). */
  views: SectionView[];
  /** Pesos de linha, estilo por categoria e detalhe por escala (decisão 0015); ausente = padrão. */
  graphics?: ProjectGraphics;
  /**
   * Conjuntos de penas do usuário (EP-10). Opcional: ausente = nenhum. Não muda SCHEMA_VERSION.
   */
  penSets?: Record<Id, UserPenSet>;
  /**
   * Estilos de linha do projeto (Revit: Line Styles): peso, cor e padrão das linhas de detalhe. Ausente = os embutidos
   * (`LINE_STYLES_DEFAULT`); a primeira edição grava a lista inteira. Opcional e aditivo: não muda SCHEMA_VERSION.
   */
  lineStyles?: LineStyle[];
  /**
   * Tipos de região preenchida do projeto (hachura, fundo, contorno e rótulo). Ausente = os 14 embutidos
   * (`FILLED_REGION_TYPES_DEFAULT`); a primeira edição ou migração de região antiga grava a lista. Não muda SCHEMA_VERSION.
   */
  filledRegionTypes?: FilledRegionType[];
  /** Gráficos do modelo 3D (decisão 0015); ausente = padrão. */
  view3d?: View3DSettings;
  /** ID estável do projeto e substituições de visualização de plugins (pluginData.ts); ausente = nenhum. */
  plugins?: import('./pluginData.ts').PluginProjectData;
  /** Moveis importados (assets de malha; instancias sao elementos `furniture`). Ausente = nenhum. Sem migracao. */
  furniture?: FurnitureProjectData;
  /**
   * Pontos de vista 3D salvos (decisão 0040): catálogo do projeto, referenciado pelas pranchas. Ausente = nenhum.
   * Ver `view3dPoints.ts`.
   */
  view3dPoints?: View3DPoint[];
  /** Gráficos do corte e da elevação (decisão 0015); ausente = padrão. */
  sectionGraphics?: ViewGraphics;
  /**
   * Configuração de render persistida (F1.16, `SCHEMAS §1.2`): atmosfera, qualidade de projeto, sombras,
   * terreno, padrões de saída e overrides. **Opcional**: ausente = nunca configurado; a semeadura é só em
   * memória e a primeira alteração real grava o bloco completo. `Project.render.version` versiona o bloco,
   * independente do `schemaVersion` do arquivo (que continua 30 — `D-R-SCHEMA-BUMP = A`).
   */
  render?: ProjectRender;
  /** Pranchas (decisão 0022); ausente = nenhuma. */
  sheets?: Sheet[];
  /**
   * Modelo do rótulo de vista das pranchas (posição/tamanhos da escala e do número, linha sob o nome). Ausente em
   * arquivo antigo = aparência anterior; projeto novo nasce com a escala abaixo do nome e menor.
   */
  sheetViewLabel?: SheetViewLabelConfig;
  /** Modelos de carimbo e de prancha do projeto (os embutidos valem sem estar aqui). Ver `stamp.ts`. */
  stampTemplates?: StampTemplate[];
  /** Dados da obra e do escritório herdados pelos carimbos de todas as pranchas; ausente = só o que cada prancha tem. */
  titleData?: ProjectTitleData;
  /** Campos de carimbo criados pelo usuário (nome e valor); ausente = nenhum. Ver `stampFields.ts`. */
  stampFields?: ProjectStampField[];
  sheetTemplates?: SheetTemplate[];
  /** Grades de eixos (Revit: Grid); ausente = nenhuma. Ver `grid.ts`. */
  grids?: Grid[];
  /** Tipos de grade gravados; os padrão (`DEFAULT_GRID_TYPES`) valem sem estar aqui. */
  gridTypes?: Record<Id, GridType>;
  /** Plantas de área (uma por pavimento); ausente = nenhuma. */
  areaPlans?: AreaPlan[];
  /** Plantas de piso ADICIONAIS por disciplina (decisão 0060); a planta padrão de cada nível é o próprio `Level`. Ausente = nenhuma. */
  planViews?: PlanView[];
  /** Vistas 3D salvas do projeto (plano de UX das disciplinas); a vista 3D padrão é `Project.view3d`. Ausente = nenhuma. */
  view3dViews?: View3DView[];
  /**
   * Disciplinas criadas pelo usuário, além das cinco embutidas (decisão 0060, adendo 3). Ausente = só as embutidas.
   * Entrada malformada é ignorada na leitura; nunca quebra.
   */
  disciplines?: ProjectDiscipline[];
  /**
   * Perfil de tom por categoria de cada disciplina (`disciplina → categoria → tom`), adendo 3, decisão 3.
   * Ausente = predefinido; categoria ou tom inválido é ignorado na leitura, nunca quebra.
   */
  disciplineProfiles?: Record<string, DisciplineProfile>;
  /**
   * Remapeamento da disciplina de origem de uma categoria (adendo 3, decisão 3). Ausente = origem do registro
   * (`registroCategorias.ts`); valor inválido é ignorado na leitura, nunca quebra. As chaves `peca:<categoria>`
   * (`categoriasDePeca.ts`) mandam as famílias de uma categoria de peça para outra disciplina (0.2.9, disciplinas por
   * configuração); são chaves de texto novas dentro do mesmo campo, então não há campo nem versão de esquema novos.
   */
  categoryDiscipline?: Partial<Record<GraphicsCategory | ChaveDePeca, Discipline>>;
  /** Categorias de ambiente; ausente = as padrão (`DEFAULT_ROOM_CATEGORIES`). */
  roomCategories?: RoomCategory[];
  /** Esquemas de cores das plantas de área; ausente = nenhum. */
  colorSchemes?: ColorScheme[];
  /**
   * Estilo das camadas do DXF por nome de camada (cor ACI, espessura e tipo de linha), editado no diálogo de exportação.
   * Ausente = o padrão montado pelo escritor (categoria gráfica e escala). Ver `dxfLayerStyle.ts`.
   */
  dxfLayers?: Record<string, DxfLayerStyle>;
  /**
   * Miniatura da vista 3D (`data:` URL JPEG/WebP), gravada ao salvar na biblioteca: é o card da tela inicial. Fica
   * dentro do documento para viajar com o projeto (não tem como perder nem trocar a imagem), e NÃO entra na geometria
   * nem nas assinaturas de nível — refazer a miniatura não remonta nada.
   */
  thumbnail?: string;
}

export const isRoof = (e: Element | undefined): e is Roof => e?.kind === 'roof';
export const isSlab = (e: Element | undefined): e is Slab => e?.kind === 'slab';
export const isCeiling = (e: Element | undefined): e is Ceiling => e?.kind === 'ceiling';
export const isFloor = (e: Element | undefined): e is Floor => e?.kind === 'floor';
export const isWall = (e: Element | undefined): e is Wall => e?.kind === 'wall';
export const isOpening = (e: Element | undefined): e is Opening => e?.kind === 'door' || e?.kind === 'window';
export const isStair = (e: Element | undefined): e is Stair => e?.kind === 'stair';
export const isRamp = (e: Element | undefined): e is Ramp => e?.kind === 'ramp';
export const isGuardaCorpo = (e: Element | undefined): e is GuardaCorpo => e?.kind === 'railing';
export const isPlanta = (e: Element | undefined): e is Planta => e?.kind === 'planta';
export const isEspalhamento = (e: Element | undefined): e is Espalhamento => e?.kind === 'espalhamento';
export const isTrepadeira = (e: Element | undefined): e is Trepadeira => e?.kind === 'trepadeira';
export const isBrise = (e: Element | undefined): e is Brise => e?.kind === 'brise';
export const isRoom = (e: Element | undefined): e is Room => e?.kind === 'room';
export const isGeneric = (e: Element | undefined): e is Generic => e?.kind === 'generic';
export const isColumn = (e: Element | undefined): e is Column => e?.kind === 'column';
export const isBeam = (e: Element | undefined): e is Beam => e?.kind === 'beam';
export const isFooting = (e: Element | undefined): e is Footing => e?.kind === 'footing';
export const isPile = (e: Element | undefined): e is Pile => e?.kind === 'pile';
export const isComponent = (e: Element | undefined): e is Component => e?.kind === 'component';
export const isPool = (e: Element | undefined): e is Pool => e?.kind === 'pool';
