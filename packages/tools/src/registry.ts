import type { SketchTarget } from '@hestia/geom';
import type { Tool, ToolEnv } from './types.ts';
import { t as translate, TOOL_LABEL_EN, type DictKey, type Lang } from './i18n.ts';
import { PerimeterTool } from './perimeterTool.ts';
import { WallTool } from './wallTool.ts';
import { OpeningTool } from './openingTool.ts';
import { CurtainOpeningTool } from './curtainOpeningTool.ts';
import { CurtainGridLineTool } from './curtainGridLineTool.ts';
import { SelectTool } from './selectTool.ts';
import { MirrorTool, MoveTool, RotateTool } from './transformTools.ts';
import { SectionAlignTool } from './sectionEditTools.ts';
import { SectionMoveTool } from './sectionMoveTool.ts';
import { ArrayTool } from './arrayTool.ts';
import { OffsetTool } from './offsetTool.ts';
import { AlignTool } from './alignTool.ts';
import { MeasureTool } from './trimAlign.ts';
import { TrimTool } from './trimTool.ts';
import { JoinTool } from './joinTool.ts';
import { SplitTool } from './splitTool.ts';
import { SectionTool } from './sectionTool.ts';
import { RehostTool } from './rehostTool.ts';
import { FloorTool } from './floorTool.ts';
import { SlabTool } from './slabTool.ts';
import { CeilingTool } from './ceilingTool.ts';
import { SlopeTool } from './slabSlopeTool.ts';
import { ParallelTool } from './parallelTool.ts';
import { RoofTool } from './roofTool.ts';
import { RoofExtrusionTool } from './roofExtrusionTool.ts';
import { RoofArrowTool } from './roofArrowTool.ts';
import { AttachRoofTool, DetachAllTool, DetachRoofTool } from './attachRoofTool.ts';
import { StairTool } from './stairTool.ts';
import { StairRunTool } from './stairRunTool.ts';
import { RampTool } from './rampTool.ts';
import { PoolContourTool, PoolTool } from './poolTool.ts';
import { GuardaCorpoTool } from './guardaCorpoTool.ts';
import { BriseTool } from './briseTool.ts';
import { DimensionTool } from './dimensionTool.ts';
import { AngularDimensionTool } from './angularDimensionTool.ts';
import { TextTool } from './textTool.ts';
import { RoomTool } from './roomTool.ts';
import { RoomSeparatorTool } from './roomSeparatorTool.ts';
import { OpeningFaceTool3d, OpeningShaftTool3d } from './aberturaTool3d.ts';
import { DetailLineTool } from './detailLineTool.ts';
import { DetailRegionTool } from './detailRegionTool.ts';
import { TagTool } from './tagTool.ts';
import { DefineNorthTool, NorthArrowTool, RevisionCloudTool, SpotCoordinateTool, SpotElevationTool } from './annotationExtraTools.ts';
import { GridTool } from './gridTool.ts';
import { LevelTool } from './levelTool.ts';
import { PasteTool } from './pasteTool.ts';
import { TerrainTool } from './terrainTool.ts';
import { TerrainEditTool } from './terrainEditTool.ts';
import { TerrainLabelTool, TerrainSpotTool } from './terrainLabelTool.ts';
import { TerrainRegionTool } from './terrainRegionTool.ts';
import { LotTool } from './lotTool.ts';
import { ColumnTool } from './columnTool.ts';
import { PlantaTool, PincelTool } from './vegetacaoTool.ts';
import { TrepadeiraTool } from './trepadeiraTool.ts';
import { BeamTool } from './beamTool.ts';
import { FootingTool } from './footingTool.ts';
import { PileTool } from './pileTool.ts';
import { MassTool } from './massTool.ts';
import { ComponentTool } from './componentTool.ts';
import { FurnitureTool } from './furnitureTool.ts';
import { TuboTool } from './tuboTool.ts';
import { DutoTool } from './dutoTool.ts';
import { EletrodutoTool } from './eletrodutoTool.ts';
import { LigarTool } from './ligarTool.ts';
import { PecaLinhaTool } from './pecaLinhaTool.ts';
import { BandejaTool } from './bandejaTool.ts';
import { InterruptorTool } from './interruptorTool.ts';
import { GradeAmbienteTool } from './gradeAmbienteTool.ts';
import { RotaFugaTool } from './rotaFugaTool.ts';

export type ToolId = 'select' | 'wall' | 'component' | 'tubo' | 'duto' | 'eletroduto' | 'furniture' | 'floor' | 'slab' | 'ceiling' | 'slope' | 'door' | 'window' | 'curtainDoor' | 'curtainWindow' | 'curtainGridLine' | 'move' | 'copy' | 'rotate' | 'mirror' | 'array' | 'offset' | 'parallel' | 'trim' | 'align' | 'joins' | 'split' | 'measure' | 'level' | 'section' | 'rehost' | 'roof' | 'roofarrow' | 'roofextrusion' | 'attachroof' | 'detachroof' | 'detachall' | 'stair' | 'stairrun' | 'ramp' | 'pool' | 'poolContour' | 'railing' | 'brise' | 'planta' | 'pincel' | 'trepadeira' | 'dimension' | 'angularDimension' | 'spotElevation' | 'spotCoordinate' | 'northArrow' | 'defineNorth' | 'revisionCloud' | 'grid' | 'text' | 'room' | 'roomsep' | 'openingFace' | 'openingShaft' | 'detailLine' | 'filledRegion' | 'tag' | 'perimeter' | 'paste' | 'column' | 'beam' | 'footing' | 'pile' | 'mass' | 'plugin' | 'terrain' | 'terrainEdit' | 'terrainLabel' | 'terrainSpot' | 'terrainRegion' | 'lot' | 'ligar' | 'pecaLinha' | 'bandeja' | 'interruptor' | 'gradeAmbiente' | 'rotaFuga';

export const TOOL_GROUPS: Array<{ title: string; tools: ToolId[] }> = [
  { title: 'Construir', tools: ['wall', 'component', 'tubo', 'duto', 'eletroduto', 'ligar', 'pecaLinha', 'bandeja', 'interruptor', 'gradeAmbiente', 'rotaFuga', 'column', 'beam', 'footing', 'pile', 'door', 'window', 'curtainDoor', 'curtainWindow', 'curtainGridLine', 'floor', 'slab', 'ceiling', 'roof', 'stair', 'stairrun', 'ramp', 'pool', 'poolContour', 'railing', 'brise', 'planta', 'pincel', 'trepadeira', 'room', 'openingFace', 'openingShaft'] },
  { title: 'Modificar', tools: ['move', 'copy', 'rotate', 'mirror', 'array', 'offset', 'parallel', 'trim', 'align', 'joins', 'split', 'rehost', 'slope', 'attachroof', 'detachroof', 'detachall'] },
  { title: 'Anotar', tools: ['level', 'dimension', 'angularDimension', 'spotElevation', 'spotCoordinate', 'text', 'detailLine', 'filledRegion', 'revisionCloud', 'tag', 'northArrow'] },
  { title: 'Medir', tools: ['measure'] },
];

/** Chave do título de cada grupo da faixa (PT é o fallback de `TOOL_GROUPS`). */
const GROUP_KEYS: Record<string, DictKey> = {
  Construir: 'tl_grp_build',
  Modificar: 'tl_grp_modify',
  Anotar: 'tl_grp_annotate',
  Medir: 'tl_grp_measure',
};

/** Título do grupo no idioma pedido (o título PT desconhecido volta como veio). */
export function toolGroupTitle(title: string, lang: Lang = 'pt'): string {
  const key = GROUP_KEYS[title];
  return key ? translate(lang, key) : title;
}

/** Cria a ferramenta. `perimeterTarget` só vale para 'perimeter' (o elemento que o perímetro cria ou edita). */
export function createTool(id: ToolId, env: ToolEnv, perimeterTarget: SketchTarget = 'roof'): Tool {
  switch (id) {
    case 'select':
      return new SelectTool(env);
    case 'furniture':
      return new FurnitureTool(env);
    case 'tubo':
      return new TuboTool(env);
    case 'duto':
      return new DutoTool(env);
    case 'eletroduto':
      return new EletrodutoTool(env);
    case 'ligar':
      return new LigarTool(env);
    case 'pecaLinha':
      return new PecaLinhaTool(env);
    case 'bandeja':
      return new BandejaTool(env);
    case 'interruptor':
      return new InterruptorTool(env);
    case 'gradeAmbiente':
      return new GradeAmbienteTool(env);
    case 'rotaFuga':
      return new RotaFugaTool(env);
    case 'paste':
      return new PasteTool(env);
    case 'terrain':
      return new TerrainTool(env);
    case 'terrainEdit':
      return new TerrainEditTool(env);
    case 'terrainLabel':
      return new TerrainLabelTool(env);
    case 'terrainSpot':
      return new TerrainSpotTool(env);
    case 'terrainRegion':
      return new TerrainRegionTool(env);
    case 'lot':
      return new LotTool(env);
    case 'plugin': // SUPLEMENTOS: a ferramenta de suplemento é criada pelo app (`PluginTool`, com a ponte do handler); aqui só o reserva.
      return new SelectTool(env);
    case 'perimeter':
      return new PerimeterTool(env, perimeterTarget);
    case 'wall':
      return new WallTool(env);
    case 'component':
      return new ComponentTool(env);
    case 'floor':
      return new FloorTool(env);
    case 'slab':
      return new SlabTool(env);
    case 'ceiling':
      return new CeilingTool(env);
    case 'slope':
      return new SlopeTool(env);
    case 'roof':
      return new RoofTool(env);
    case 'roofarrow':
      return new RoofArrowTool(env);
    case 'roofextrusion':
      return new RoofExtrusionTool(env);
    case 'attachroof':
      return new AttachRoofTool(env);
    case 'detachroof':
      return new DetachRoofTool(env);
    case 'detachall':
      return new DetachAllTool(env);
    case 'stair':
      return new StairTool(env);
    case 'stairrun':
      return new StairRunTool(env);
    case 'ramp':
      return new RampTool(env);
    case 'pool':
      return new PoolTool(env);
    case 'poolContour':
      return new PoolContourTool(env);
    case 'railing':
      return new GuardaCorpoTool(env);
    case 'brise':
      return new BriseTool(env);
    case 'dimension':
      return new DimensionTool(env);
    case 'angularDimension':
      return new AngularDimensionTool(env);
    case 'grid':
      return new GridTool(env);
    case 'text':
      return new TextTool(env);
    case 'room':
      return new RoomTool(env);
    case 'roomsep':
      return new RoomSeparatorTool(env);
    case 'openingFace':
      return new OpeningFaceTool3d(env);
    case 'openingShaft':
      return new OpeningShaftTool3d(env);
    case 'detailLine':
      return new DetailLineTool(env);
    case 'filledRegion':
      return new DetailRegionTool(env);
    case 'tag':
      return new TagTool(env);
    case 'door':
      return new OpeningTool(env, 'door');
    case 'window':
      return new OpeningTool(env, 'window');
    case 'curtainDoor':
      return new CurtainOpeningTool(env, 'curtainDoor');
    case 'curtainWindow':
      return new CurtainOpeningTool(env, 'curtainWindow');
    case 'curtainGridLine':
      return new CurtainGridLineTool(env);
    case 'move':
      return env.section?.() ? new SectionMoveTool(env) : new MoveTool(env, false);
    case 'copy':
      return env.section?.() ? new SectionMoveTool(env, true) : new MoveTool(env, true);
    case 'rotate':
      return new RotateTool(env);
    case 'mirror':
      return new MirrorTool(env);
    case 'array':
      return new ArrayTool(env);
    case 'offset':
      return new OffsetTool(env);
    case 'parallel':
      return new ParallelTool(env);
    case 'trim':
      return new TrimTool(env);
    case 'align':
      return env.section?.() || env.isSectionView?.() ? new SectionAlignTool(env) : new AlignTool(env);
    case 'joins':
      return new JoinTool(env);
    case 'split':
      return new SplitTool(env);
    case 'measure':
      return new MeasureTool(env);
    case 'level':
      return new LevelTool(env);
    case 'rehost':
      return new RehostTool(env);
    case 'section':
      return new SectionTool(env);
    case 'column':
      return new ColumnTool(env);
    case 'planta':
      return new PlantaTool(env);
    case 'pincel':
      return new PincelTool(env);
    case 'trepadeira':
      return new TrepadeiraTool(env);
    case 'beam':
      return new BeamTool(env);
    case 'footing':
      return new FootingTool(env);
    case 'pile':
      return new PileTool(env);
    case 'spotElevation':
      return new SpotElevationTool(env);
    case 'spotCoordinate':
      return new SpotCoordinateTool(env);
    case 'northArrow':
      return new NorthArrowTool(env);
    case 'defineNorth':
      return new DefineNorthTool(env);
    case 'revisionCloud':
      return new RevisionCloudTool(env);
    case 'mass':
      return new MassTool(env);
  }
}

export const TOOL_LABEL: Record<ToolId, string> = {
  select: 'Selecionar',
  paste: 'Colar',
  plugin: 'Suplemento',
  furniture: 'Móvel',
  wall: 'Parede',
  component: 'Componente',
  tubo: 'Tubo',
  duto: 'Duto',
  eletroduto: 'Eletroduto',
  ligar: 'Ligar',
  pecaLinha: 'Peça em linha',
  bandeja: 'Bandeja',
  interruptor: 'Interruptor',
  gradeAmbiente: 'Grade no ambiente',
  rotaFuga: 'Rota de fuga',
  floor: 'Piso',
  slab: 'Laje',
  ceiling: 'Forro',
  roof: 'Telhado',
  slope: 'Inclinação',
  roofarrow: 'Seta de inclinação',
  roofextrusion: 'Telhado por extrusão',
  door: 'Porta',
  window: 'Janela',
  curtainDoor: 'Porta na parede cortina',
  curtainWindow: 'Janela na parede cortina',
  curtainGridLine: 'Linha de grade na cortina',
  move: 'Mover',
  copy: 'Copiar',
  rotate: 'Rotacionar',
  mirror: 'Espelhar',
  array: 'Matriz',
  offset: 'Deslocar',
  parallel: 'Parede paralela',
  trim: 'Aparar',
  align: 'Alinhar',
  joins: 'Junção',
  split: 'Dividir',
  measure: 'Medir',
  level: 'Nível',
  section: 'Corte',
  rehost: 'Trocar anfitriã',
  attachroof: 'Anexar topo',
  detachroof: 'Desanexar topo',
  detachall: 'Desanexar tudo',
  stair: 'Escada por croqui',
  stairrun: 'Escada (reta/L/U/caracol)',
  ramp: 'Rampa',
  pool: 'Piscina',
  poolContour: 'Piscina por contorno',
  railing: 'Guarda-corpo',
  brise: 'Brise',
  planta: 'Planta',
  pincel: 'Pincel de plantas',
  trepadeira: 'Trepadeira',
  dimension: 'Cota',
  angularDimension: 'Cota angular',
  spotElevation: 'Cota de elevação',
  spotCoordinate: 'Coordenada de ponto',
  northArrow: 'Seta norte',
  defineNorth: 'Definir norte na planta',
  revisionCloud: 'Nuvem de revisão',
  grid: 'Grade',
  text: 'Texto',
  room: 'Ambiente',
  roomsep: 'Separador de ambiente/área',
  openingFace: 'Abertura por face',
  openingShaft: 'Poço',
  detailLine: 'Linha de detalhe',
  filledRegion: 'Região preenchida',
  tag: 'Etiqueta',
  perimeter: 'Perímetro',
  terrain: 'Topografia',
  terrainEdit: 'Editar terreno',
  terrainLabel: 'Rótulo de curva',
  terrainSpot: 'Cota de ponto',
  terrainRegion: 'Região de terreno',
  lot: 'Linhas de propriedade',
  column: 'Pilar',
  beam: 'Viga',
  footing: 'Sapata',
  pile: 'Estaca',
  mass: 'Massa',
};

/** Rótulo da ferramenta no idioma pedido (PT de `TOOL_LABEL` é o fallback). */
export function toolLabelLang(id: ToolId, lang: Lang = 'pt'): string {
  return lang === 'en' ? (TOOL_LABEL_EN[id] ?? TOOL_LABEL[id]) : TOOL_LABEL[id];
}

