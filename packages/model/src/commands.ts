/* eslint-disable max-lines */
import { acompanharBorda, direcaoComReserva, direcaoNaCopia, issueDirecaoArmadura, soltarLajesDeVigas } from './direcaoLaje.ts';
import { applyTransform, type Transform, type Vec2 } from '@hestia/geom';
import { validarNegativasApoio } from './vigaApoios.ts';
import { validarCamposArmaduraApoioLaje } from './lajeArmaduraApoio.ts';
import {
  isCeiling,
  isFloor,
  isSlab,
  isRoof,
  isStair,
  isRamp,
  isOpening,
  isWall,
  isRoom,
  isComponent,
  isGeneric,
  genericIssue,
  isColumn,
  isBeam,
  isFooting,
  isPile,
  isPool,
  isBrise,
  isPlanta,
  isEspalhamento,
  isTrepadeira,
  type Ceiling,
  type CeilingType,
  type Column,
  type Beam,
  type Footing,
  type Pile,
  type Element,
  type Floor,
  type FloorType,
  type Generic,
  type Slab,
  type Roof,
  type RoofType,
  type SlabType,
  type Id,
  type Room,
  type TagField,
  type Stair,
  type StairLanding,
  type StairRun,
  type StairType,
  type Pool,
  type Brise,
  type PoolType,
  type Ramp,
  type RampType,
  type JoinConfig,
  type Level,
  type Mass,
  type Material,
  type Opening,
  type OpeningPlane,
  type OpeningType,
  type Project,
  type SectionView,
  type ViewHiddenTarget,
  type Wall,
  type WallType,
} from './types.ts';
import { wallTiltIssue, wallTiltOf } from './wallTilt.ts';
import { splitWall } from './splitWall.ts';
import {
  ajustarApoiosAposTransformar,
  applyLajePaineisCommand,
  criadorDeGruposDeCopia,
  limparApoiosDasVigas,
  remapearApoiosDeCopia,
  revalidarApoiosDasVigas,
  sanitizarApoiosBordaLaje,
} from './lajePaineisCommands.ts';
import {
  acompanharTransformacaoVigas,
  acompanharVigasAlteradas,
  executarLoteVigas,
  marcarGrupoNoLoteAcompanhamento,
} from './lajePaineisAcompanhamento.ts';
import { setOpeningHost } from './openingHost.ts';
import { isOpeningPlane } from './openingPlane.ts';
import { changesWallEnds, clampOffset, rehostOpenings, wallEndsPatchOf, type WallEndsPatch } from './hostedOffset.ts';
import { applyElementLevel, hasLevel, type SetElementLevel } from './elementLevel.ts';
import { transformStair } from './stairTransform.ts';
import { poolTypes } from './pool.ts';
import { transformRamp } from './rampTransform.ts';
import { semOrigemMassa, transformCad, transformCeiling, transformFloor, transformRoof, transformSlab } from './transformPlanar.ts';
import { CONJUNTO_PADRAO_ID, normalizarConjunto } from './conjuntosSimbolos.ts';
import { isCad, type CadDrawing } from './cad.ts';
import { stairTypeIssue } from './stair.ts';
import { rampTypeIssue } from './ramp.ts';
import { idCatalogoNeutro, perfilNormaRampaNeutro } from './migrarIdsCatalogo.ts';
import { openingTypeIssue, toggleFavoriteIn } from './opening.ts';
import { withBridgedComposition } from './openingCompositionOf.ts';
import { comTerminoValido } from './termino.ts';
import { viewRangeIssues, type ViewRange } from './viewRange.ts';
import type { DxfLayerStyle } from './dxfLayerStyle.ts';
import type { DimensionStyle } from './dimensionContract.ts';
import { removeTagFamilyFrom, tagFamiliesOf, tagFamilyIssue, writeTagFamily, type TagFamily } from './tagFamily.ts';
import {
  removeNorthArrowFamilyFrom, removeRevisionCloudFamilyFrom, removeSpotFamilyFrom, removeTextFamilyFrom,
  removeRoomLabelFamilyFrom, roomLabelFamiliesOf, roomLabelFamilyIssue, writeRoomLabelFamily,
  writeNorthArrowFamily, writeRevisionCloudFamily, writeSpotFamily, writeTextFamily,
  type NorthArrowFamily, type RevisionCloudFamily, type RoomLabelFamily, type SpotFamily, type TextFamily,
} from './annotationFamilies.ts';
import {
  removeLotFamilyFrom, removeTerrainTextFamilyFrom, writeLotFamily, writeTerrainTextFamily,
  type LotFamily, type TerrainTextFamily,
} from './terrainLotFamilies.ts';
import type { MarkAssignment } from './marks.ts';
import { dimensionFamilyIssue, dimensionFamiliesOf, removeDimensionFamilyFrom, writeDimensionFamily, type DimensionFamily } from './dimensionFamily.ts';
import type { ChaveDePeca } from './categoriasDePeca.ts';
import type { DeepPartial, GraphicsCategory, ProjectGraphics, View3DSettings, ViewGraphics, ViewHidden } from './graphics.ts';
import { applyViewHidden } from './viewHiddenCommands.ts';
import { applySectionAnnotations } from './sectionAnnotationCommands.ts';
import type { SectionAnnotations } from './sectionAnnotations.ts';
import { applySectionLevelExtent, type SectionLevelExtent } from './sectionLevelExtents.ts';
import { applySectionLevelHead, type SectionLevelHead } from './sectionLevelHeads.ts';
import {
  applyLevelDiscipline,
  applyDeletePenSet,
  applyLevelGraphics,
  applyProjectGraphics,
  applySavePenSet,
  applySectionGraphics,
  applyView3D,
  applyView3dDiscipline,
  resetLevelGraphics,
  resetSectionGraphics,
  resetView3D,
} from './graphicsCommands.ts';
import { applyRender, resetRender } from './renderCommands.ts';
import type { ProjectRender, RenderDeepPartial } from './renderSettings.ts';
import type { UserPenSet } from './penSets.ts';
import type { LineStyle } from './lineStyles.ts';
import { applyRemoveLineStyle, applyUpsertLineStyle } from './lineStyleCommands.ts';
import type { FilledRegionType } from './filledRegionTypes.ts';
import { applyRemoveFilledRegionType, applyUpsertFilledRegionType } from './filledRegionCommands.ts';

import { newId } from './ids.ts';
import { coletarPecasDependentes, marcarRascunhoUsado, marcarRelacoesMudaram, obterIndiceElementos, preservaRelacoes } from './indiceElementosComando.ts';
import { applyAnnotationCommand, type AnnotationCommand } from './annotations.ts';
import { applySheetCommand, dropOrphanViewports, type SheetCommand } from './sheetCommands.ts';
import { applyPluginDataCommand, prunePluginElementData, type PluginDataCommand } from './pluginData.ts';
import { applyView3DPointCommand, type View3DPointCommand } from './view3dPoints.ts';
import { applyGridCommand, type GridCommand } from './grid.ts';
import { applyStructuralCommand, aplicarMarcaEArmaduraDeCopia, syncLinkedFootingsOnColumnPatch, syncLinkedFootingsOnTransform, transformBeam, transformColumn, transformFooting, transformPile, unlinkFootingsOfDeletedColumns, type StructuralCommand } from './structuralCommands.ts';
import { validarArmaduraPosicoes } from './camposEstruturais.ts';
import { applyCircuitoCommand, type CircuitoCommand } from './circuitosCommands.ts';
import { applyMep029Command, limparRotasDoNivel, type Mep029Command } from './mep029Commands.ts';
import { ajustarLinhasDeGrupos, applyComponentCommand, removerMembrosExcluidos, type ComponentCommand } from './componentCommands.ts';
import { transformComponent } from './componentes.ts';
import { applyViewCommand } from './viewCommands.ts';
import { applyCeilingCommand } from './ceilingCommands.ts';
import { applyPluginContentCommand, type PluginContentCommand } from './pluginContentCommands.ts'; // SUPLEMENTOS:
import { applyGuardaCorpoCommand } from './guardaCorpoCommands.ts';
import { applyBriseCommand, transformBrise } from './briseCommands.ts';
import { applyVegetacaoCommand, soltarVegetacaoDeHospedeiros, transformEspalhamento, transformPlanta, transformTrepadeira, vegetacaoDependenteDe } from './vegetacaoCommands.ts';
import { applyTerrainCommand } from './terrainCommands.ts';
import { applyLotCommand } from './lotCommands.ts';
import { isTerrain, isTerrainRegion, transformTerrain, transformTerrainRegion } from './terrain.ts';
import { isLot, transformLot } from './lot.ts';
import type { Localizacao } from './localizacao.ts';
import type { OpTerreno, Terrain, TerrainRegion } from './terrainTypes.ts';
import type { TerrainType } from './terrainTipo.ts';
import type { Lot } from './lotTypes.ts';
import { applyMassCommand } from './massCommands.ts';
import { isMass, transformMass } from './mass.ts';
import type { ArranjoMassa, SecaoMassa } from './massTypes.ts';
import { applyCurtainCommand, prepararTipoParede } from './curtainCommands.ts';
import type { AddedGridLine, CellOpeningPatch, CurtainHost, CurtainPanelType, LineRef, MullionType } from './wallCurtainTypes.ts';
import { ajustarCortinasAlteradas, dimensoesCortinas } from './curtainRemap.ts';
import { applyCurtainOpeningCommand } from './curtainOpeningCommands.ts';
import { applyCurtainHostCommand, sincronizarCortinasEmbutidas, temCortinaEmbutida, transformarHospedados } from './curtainHost.ts';
import { rehostPecasHospedadas, sincronizarPecasHospedadas, soltarPecasDeHospedeirosExcluidos, temPecaHospedada, transformarPecasHospedadas } from './pecasHospedadas.ts';
import { transformarGuardaCorpos } from './guardaCorpoTransform.ts';
import type { GuardaCorpo, TipoGuardaCorpo } from './guardaCorpoTypes.ts';
import type { PerfilNorma } from './guardaCorpoNorma.ts';
import { applyRoomCommand } from './roomCommands.ts';
import { applyOutlineCommand } from './outlineCommands.ts';
import { applyCopyLinkCommand } from './copyLinkCommands.ts';
import { applyFurnitureCommand, type FurnitureCommand } from './furniture/commands.ts';
import { applySobreposicaoCommand, type SobreposicaoCommand } from './sobreposicaoCommands.ts';
import { isFurniture, transformFurniture } from './furniture/geometry.ts';
import { applyFacePaintCommand, type FacePaintCommand } from './facePaint.ts';
import type { CopyLink } from './copyLink.ts';
import { applyPlanViewCommand, dropPlanViewsOfLevel, type PlanViewPatch } from './planViewCommands.ts';
import { applyProjectionCommand } from './projections.ts';
import type { PlanProjection } from './projections.ts';
import { applyView3dViewCommand, type View3dViewPatch } from './view3dViewCommands.ts';
import type { View3DView } from './view3dViews.ts';
import type { Discipline, PlanView } from './planView.ts';
import { applyDisciplineProfileCommand } from './disciplineProfileCommands.ts';
import type { DisciplineProfile, ProjectDiscipline } from './disciplineProfile.ts';
import { applyAreaPlanCommand, dropAreaPlansOfLevel, dropRoomTags, prunePlanElementTags } from './areaPlanCommands.ts';
import type { AreaPlan, ColorScheme, RoomCategory, RoomTag } from './areaPlan.ts';
import type { Lang } from './i18n.ts';
import { t, textFor } from './i18n.ts';
import { clearJoinResidue, movesWallEnds, snapshotEnds } from './wallJoinResidue.ts';
import { normalizarEscalasDetalhamento, type EscalaDetalhamentoPeca, type EscalasDetalhamento } from './detalhamentoEscalas.ts';

/** Comando = dados serializáveis. A única forma de escrever no modelo (docs/01 §5). */
export type Command =
  | { type: 'addWall'; wall: Omit<Wall, 'order'> }
  | { type: 'addCadDrawing'; cad: Omit<CadDrawing, 'order'> }
  | { type: 'updateCadDrawing'; id: Id; patch: Partial<Pick<CadDrawing, 'name' | 'visible' | 'offsetZ'>> }
  | { type: 'addGeneric'; generic: Omit<Generic, 'order'> }
  | { type: 'updateGeneric'; id: Id; patch: Partial<Omit<Generic, 'id' | 'kind' | 'order'>> }
  | { type: 'addCopyLink'; link: CopyLink }
  | { type: 'deleteCopyLink'; id: Id }
  | { type: 'addOpening'; opening: Opening }
  | { type: 'addFloor'; floor: Omit<Floor, 'order'> }
  | { type: 'addSlab'; slab: Omit<Slab, 'order'> }
  | { type: 'addRoof'; roof: Omit<Roof, 'order'> }
  | { type: 'addCeiling'; ceiling: Omit<Ceiling, 'order'> }
  | { type: 'addCeilings'; ceilings: Omit<Ceiling, 'order'>[] }
  | { type: 'updateCeiling'; id: Id; patch: Partial<Omit<Ceiling, 'id' | 'kind' | 'order'>> }
  | { type: 'removeCeiling'; id: Id }
  | { type: 'upsertCeilingType'; ceilingType: CeilingType }
  | { type: 'deleteCeilingType'; id: Id }
  | { type: 'duplicateCeilingType'; id: Id; newId: Id; name: string }
  | { type: 'addRoom'; room: Omit<Room, 'order'> }
  | { type: 'updateRoom'; id: Id; patch: Partial<Omit<Room, 'id' | 'kind' | 'order'>> }
  | { type: 'removeRoom'; id: Id }
  | { type: 'upsertRoofType'; roofType: RoofType }
  | { type: 'deleteRoofType'; id: Id }
  | { type: 'addStair'; stair: Omit<Stair, 'order'> }
  | { type: 'upsertStairType'; stairType: StairType }
  | { type: 'deleteStairType'; id: Id }
  | { type: 'addRamp'; ramp: Omit<Ramp, 'order'> } | { type: 'upsertRampType'; rampType: RampType } | { type: 'deleteRampType'; id: Id }
  // Piscina (0.2.9): geometria, tipos e elementos internos. Apagar usa `deleteElements`.
  | { type: 'addPool'; pool: Omit<Pool, 'order'> }
  | { type: 'updatePool'; id: Id; patch: Partial<Omit<Pool, 'id' | 'kind' | 'order'>> }
  | { type: 'upsertPoolType'; poolType: PoolType }
  | { type: 'deletePoolType'; id: Id }
  // Guarda-corpo (decisão 0055 §4.4): tratados em guardaCorpoCommands.ts.
  | { type: 'addGuardaCorpo'; guardaCorpo: Omit<GuardaCorpo, 'order'> }
  | { type: 'updateGuardaCorpo'; id: Id; patch: Partial<Omit<GuardaCorpo, 'id' | 'kind' | 'order'>> }
  | { type: 'deleteGuardaCorpo'; id: Id }
  | { type: 'upsertTipoGuardaCorpo'; tipo: TipoGuardaCorpo }
  | { type: 'deleteTipoGuardaCorpo'; id: Id }
  | { type: 'upsertPerfilNorma'; perfil: PerfilNorma }
  | { type: 'deletePerfilNorma'; id: Id }
  | { type: 'setNormaGuardaCorpo'; id: Id }
  // Brise / painel de ripas: comandos próprios em briseCommands.ts.
  // Vegetação (0.3.0): comandos próprios em vegetacaoCommands.ts.
  | { type: 'addPlanta'; planta: Omit<import('./vegetacaoTypes.ts').Planta, 'order'> }
  | { type: 'updatePlanta'; id: Id; patch: Partial<Omit<import('./vegetacaoTypes.ts').Planta, 'id' | 'kind' | 'order'>> }
  | { type: 'deletePlanta'; id: Id }
  | { type: 'addEspalhamento'; espalhamento: Omit<import('./vegetacaoTypes.ts').Espalhamento, 'order'> }
  | { type: 'updateEspalhamento'; id: Id; patch: Partial<Omit<import('./vegetacaoTypes.ts').Espalhamento, 'id' | 'kind' | 'order'>> }
  | { type: 'deleteEspalhamento'; id: Id }
  | { type: 'addTrepadeira'; trepadeira: Omit<import('./vegetacaoTypes.ts').Trepadeira, 'order'> }
  | { type: 'updateTrepadeira'; id: Id; patch: Partial<Omit<import('./vegetacaoTypes.ts').Trepadeira, 'id' | 'kind' | 'order'>> }
  | { type: 'deleteTrepadeira'; id: Id }
  | { type: 'setVento'; vento: Partial<import('./vegetacaoTypes.ts').VentoCena> }
  | { type: 'addBrise'; brise: Omit<Brise, 'order'> }
  | { type: 'updateBrise'; id: Id; patch: Partial<Omit<Brise, 'id' | 'kind' | 'order'>> }
  | { type: 'deleteBrise'; id: Id }
  | { type: 'upsertTipoBrise'; tipo: import('./briseTypes.ts').TipoBrise }
  | { type: 'deleteTipoBrise'; id: Id }
  // Terreno, região de terreno, lote e localização (A.3 item 4): tratados em terrainCommands.ts e lotCommands.ts; apagar usa `deleteElements`.
  | { type: 'addTerrain'; terrain: Omit<Terrain, 'order'> }
  | { type: 'updateTerrain'; id: Id; patch: Partial<Pick<Terrain, 'name' | 'levelId' | 'intervaloCurvas' | 'mestraCada' | 'espessuraBase' | 'mostrarExistente' | 'materialId' | 'color' | 'rotuloFamilyId' | 'cotadoFamilyId'>> & { tipoId?: Id | null } }
  | { type: 'upsertTerrainType'; tipo: TerrainType }
  | { type: 'removeTerrainType'; id: Id }
  | { type: 'editTerrainFontes'; terrenoId: Id; ops: OpTerreno[] }
  | { type: 'addTerrainRegion'; regiao: Omit<TerrainRegion, 'order'> }
  | { type: 'updateTerrainRegion'; id: Id; patch: Partial<Omit<TerrainRegion, 'id' | 'kind' | 'order' | 'contorno' | 'terrenoId'>> }
  | { type: 'setTerrainRegionContorno'; id: Id; contorno: Vec2[] }
  | { type: 'addLot'; lot: Omit<Lot, 'order'> }
  | { type: 'updateLot'; id: Id; patch: Partial<Pick<Lot, 'name' | 'limites' | 'mostrarEdificavel' | 'color' | 'familyId'>> }
  | { type: 'setLotContorno'; id: Id; contorno: Vec2[]; lados: Lot['lados'] }
  | { type: 'setLocalizacao'; localizacao: Localizacao | null }
  // Massa conceitual (A.3 item 4): tratados em massCommands.ts; apagar usa `deleteElements`.
  | { type: 'addMass'; mass: Omit<Mass, 'order'> }
  | { type: 'updateMass'; id: Id; patch: Partial<Omit<Mass, 'id' | 'kind' | 'order'>> }
  | { type: 'setMassSecoes'; id: Id; secoes: SecaoMassa[] }
  | { type: 'setMassArranjo'; id: Id; arranjo: ArranjoMassa | null }
  | { type: 'upsertSlabType'; slabType: SlabType }
  | { type: 'deleteSlabType'; id: Id }
  | { type: 'upsertFloorType'; floorType: FloorType }
  | { type: 'deleteFloorType'; id: Id }
  | { type: 'updateElements'; ids: Id[]; patch: Partial<Wall> | Partial<Opening> | Partial<Floor> | Partial<Slab> | Partial<Ceiling> | Partial<Roof> | Partial<Stair> | Partial<Ramp> | Partial<Room> | Partial<Column> | Partial<Beam> | Partial<Footing> | Partial<Pile> | Partial<Pool> | Partial<Brise> }
  | { type: 'detachOutline'; id: Id }
  | { type: 'relinkOutline'; id: Id }
  | { type: 'detachCeilingRoom'; id: Id }
  | { type: 'relinkCeilingRoom'; id: Id; roomId: Id }
  | { type: 'setWallEnds'; id: Id; a?: Vec2; b?: Vec2 }
  /** Inclina várias paredes de uma vez (graus; 0 = vertical) em UM passo de desfazer; recusa tudo se alguma for inválida. */
  | { type: 'setWallTilt'; ids: Id[]; tilt: number }
  /** Ação D (etapa R): inclinação própria por parede (a cadeia contínua vem do motor, com o sinal por sentido a→b), atômica. */
  | { type: 'alignTiltOfChain'; items: Array<{ id: Id; tilt: number }> }
  /** Muda o plano do vão de várias aberturas (null = padrão do tipo) em UM passo de desfazer; recusa tudo se o valor for inválido. */
  | { type: 'setOpeningPlane'; ids: Id[]; plano: OpeningPlane | null }
  | { type: 'setJoin'; ends: Array<{ wallId: Id; end: 'a' | 'b' }>; config: JoinConfig }
  | { type: 'transform'; ids: Id[]; transform: Transform; copy?: { idMap: Record<Id, Id> } }
  | { type: 'splitWall'; id: Id; newId: Id; t: number; gap?: number; idMap?: Record<Id, Id> }
  /** Divide uma laje (existente ou contorno livre) em painéis pelas vigas do nível, num só passo de desfazer. */
  | {
      type: 'splitSlabByBeams';
      id?: Id;
      slabId?: Id;
      slab?: Omit<Slab, 'order'>;
      boundary?: Vec2[];
      holes?: Vec2[][];
      typeId?: Id;
      levelId?: Id;
      heightOffset?: number;
      ids?: Id[];
      dividir?: boolean;
      grupoLancamento?: string;
    }
  | { type: 'deleteElements'; ids: Id[] }
  | { type: 'upsertWallType'; wallType: WallType }
  | { type: 'deleteWallType'; id: Id }
  // Parede cortina (decisão 0056, §4.7): tratados em curtainCommands.ts.
  | { type: 'upsertMullionType'; mullionType: MullionType }
  | { type: 'deleteMullionType'; id: Id }
  | { type: 'upsertCurtainPanelType'; panelType: CurtainPanelType }
  | { type: 'deleteCurtainPanelType'; id: Id }
  // Parede cortina, fase 2 (§4.7): linhas, segmentos, painéis de célula e normalização (curtainCommands.ts).
  | { type: 'addGridLine'; wallId: Id; line: AddedGridLine }
  | { type: 'moveGridLine'; wallId: Id; line: LineRef; pos: number }
  | { type: 'lockGridLine'; wallId: Id; line: LineRef; locked: boolean }
  | { type: 'removeGridLine'; wallId: Id; line: LineRef }
  | { type: 'removeSegment'; wallId: Id; line: LineRef; k: number }
  | { type: 'restoreSegment'; wallId: Id; line: LineRef; k: number }
  | { type: 'setLineMullion'; wallId: Id; line: LineRef; mullionTypeId: Id | null }
  | { type: 'clearLineOverride'; wallId: Id; line: LineRef }
  | { type: 'setCellPanel'; wallId: Id; i: number; j: number; panelTypeId: Id }
  | { type: 'clearCellOverride'; wallId: Id; i: number; j: number }
  | { type: 'normalizarSobrescritas'; wallId?: Id }
  // Parede cortina, fase 5 (§7, §8): esquadria na célula e cortina embutida (curtainOpeningCommands.ts, curtainHost.ts).
  | { type: 'setCellOpening'; wallId: Id; i: number; j: number; openingTypeId: Id; flipHand: boolean; flipFacing: boolean; mark: string; fit: 'cell' | 'grid'; align?: 'center' | 'start' | 'end'; fundir: boolean }
  | { type: 'updateCellOpening'; wallId: Id; i: number; j: number; patch: CellOpeningPatch }
  | { type: 'removeCellOpening'; wallId: Id; i: number; j: number }
  | { type: 'setCurtainHost'; wallId: Id; host: CurtainHost }
  | { type: 'clearCurtainHost'; wallId: Id }
  | { type: 'upsertMaterial'; material: Material }
  | { type: 'upsertOpeningType'; openingType: OpeningType }
  | { type: 'upsertLevel'; level: Level }
  | AnnotationCommand
  | SheetCommand
  | View3DPointCommand
  | PluginDataCommand
  | PluginContentCommand // SUPLEMENTOS:
  | FurnitureCommand
  | SobreposicaoCommand
  | GridCommand
  | ComponentCommand
  | CircuitoCommand
  | Mep029Command
  | { type: 'deleteLevel'; id: Id }
  | { type: 'setLevelViewRange'; levelId: Id; patch: Partial<ViewRange> }
  | { type: 'setProjectGraphics'; patch: DeepPartial<ProjectGraphics> }
  | { type: 'upsertLineStyle'; style: LineStyle }
  | { type: 'removeLineStyle'; id: Id; reassignTo?: Id }
  | { type: 'upsertFilledRegionType'; regionType: FilledRegionType }
  | { type: 'removeFilledRegionType'; id: Id; reassignTo?: Id }
  | { type: 'savePenSet'; penSet: UserPenSet }
  | { type: 'deletePenSet'; id: Id }
  | { type: 'setLevelGraphics'; levelId: Id; patch: DeepPartial<ViewGraphics> }
  | { type: 'resetLevelGraphics'; levelId: Id }
  /** Disciplina da planta PADRÃO do nível (decisão 0060, adendo 3); `undefined` remove o campo. */
  | { type: 'setLevelDiscipline'; levelId: Id; discipline?: Discipline }
  | { type: 'setView3D'; patch: DeepPartial<View3DSettings> }
  | { type: 'resetView3D' }
  | { type: 'setRender'; patch: RenderDeepPartial<ProjectRender> }
  | { type: 'resetRender' }
  /** Disciplina de trabalho da vista 3D; `undefined` volta a "todas" (remove o campo). */
  | { type: 'setView3dDiscipline'; discipline?: Discipline }
  | { type: 'setViewHidden'; target: ViewHiddenTarget; hidden: ViewHidden | undefined }
  | { type: 'setSectionAnnotations'; sectionId: Id; annotations: SectionAnnotations | undefined }
  | { type: 'setSectionLevelExtent'; sectionId: Id; levelId: Id; extent: SectionLevelExtent | undefined }
  | { type: 'setSectionLevelHead'; sectionId: Id; levelId: Id; head: SectionLevelHead | undefined }
  | { type: 'setSectionGraphics'; patch: DeepPartial<ViewGraphics> }
  | { type: 'resetSectionGraphics' }
  | { type: 'setProjectName'; name: string }
  | { type: 'setDefaults'; patch: Partial<Project['defaults']> }
  | { type: 'setSettings'; patch: Partial<Project['settings']> }
  /** Escalas iniciais dos desenhos de detalhamento (campo opcional do projeto). `undefined` volta às escalas de sempre. */
  | { type: 'setEscalasDetalhamento'; escalas: EscalasDetalhamento | undefined }
  /** Escalas próprias de peças do detalhamento (sobrepõem o padrão do projeto); `undefined` remove a configuração. */
  | { type: 'setEscalasDetalhamentoElemento'; ids: Id[]; escalas: EscalaDetalhamentoPeca | undefined }
  /** Substitui a coleção de conjuntos de símbolos (0.2.9); `undefined` volta a ter só o padrão do programa. */
  | { type: 'setConjuntosSimbolos'; conjuntos: import('./conjuntosSimbolos.ts').ConjuntoSimbolos[] | undefined }
  | { type: 'setDimensionStyle'; patch: Partial<DimensionStyle> }
  | { type: 'upsertDimensionFamily'; family: DimensionFamily }
  | { type: 'removeDimensionFamily'; id: Id }
  | { type: 'setDefaultDimensionFamily'; id: Id }
  | { type: 'upsertTagFamily'; family: TagFamily }
  | { type: 'removeTagFamily'; id: Id }
  | { type: 'setDefaultTagFamily'; id: Id }
  | { type: 'upsertRoomLabelFamily'; family: RoomLabelFamily }
  | { type: 'removeRoomLabelFamily'; id: Id }
  | { type: 'setDefaultRoomLabelFamily'; id: Id }
  | { type: 'upsertTextFamily'; family: TextFamily }
  | { type: 'removeTextFamily'; id: Id }
  | { type: 'setDefaultTextFamily'; id: Id }
  | { type: 'upsertSpotFamily'; family: SpotFamily }
  | { type: 'removeSpotFamily'; id: Id }
  | { type: 'setDefaultSpotFamily'; kind: 'elevation' | 'coordinate'; id: Id }
  | { type: 'upsertRevisionCloudFamily'; family: RevisionCloudFamily }
  | { type: 'removeRevisionCloudFamily'; id: Id }
  | { type: 'setDefaultRevisionCloudFamily'; id: Id }
  | { type: 'upsertNorthArrowFamily'; family: NorthArrowFamily }
  | { type: 'removeNorthArrowFamily'; id: Id }
  | { type: 'setDefaultNorthArrowFamily'; id: Id }
  | { type: 'upsertTerrainTextFamily'; family: TerrainTextFamily }
  | { type: 'removeTerrainTextFamily'; id: Id }
  | { type: 'upsertLotFamily'; family: LotFamily }
  | { type: 'removeLotFamily'; id: Id }
  | { type: 'setMarks'; assignments: MarkAssignment[] }
  | { type: 'setDxfLayerStyle'; layer: string; style: DxfLayerStyle }
  | { type: 'resetDxfLayers' }
  | { type: 'toggleOpeningFavorite'; id: Id }
  | { type: 'addView'; view: SectionView }
  | { type: 'updateView'; id: Id; patch: Partial<Omit<SectionView, 'id'>> }
  | { type: 'deleteView'; id: Id }
  | { type: 'batch'; commands: Command[] }
  | { type: 'setOpeningHost'; id: Id; hostId: Id; offset: number }
  | { type: 'addAreaPlan'; plan: AreaPlan }
  | { type: 'updateAreaPlan'; id: Id; patch: Partial<Omit<AreaPlan, 'id' | 'tags'>> }
  | { type: 'removeAreaPlan'; id: Id }
  | { type: 'addPlanView'; plan: PlanView }
  | { type: 'updatePlanView'; id: Id; patch: PlanViewPatch }
  | { type: 'duplicatePlanView'; id: Id; withAnnotations?: boolean; newPlanId?: Id }
  | { type: 'removePlanView'; id: Id }
  | { type: 'addView3d'; view: View3DView }
  | { type: 'duplicateView3d'; id: Id; newViewId?: Id }
  | { type: 'updateView3d'; id: Id; patch: View3dViewPatch }
  | { type: 'removeView3d'; id: Id }
  | { type: 'setPlanGraphics'; planId: Id; patch: DeepPartial<ViewGraphics> }
  | { type: 'resetPlanGraphics'; planId: Id }
  /** Projeções entre plantas da planta de piso; `undefined` volta à linha predefinida, `[]` não desenha nenhuma. */
  | { type: 'setPlanProjections'; levelId: Id; planId?: Id; projections: PlanProjection[] | undefined }
  | { type: 'setDisciplineProfile'; discipline: Discipline; tones: DisciplineProfile | null }
  | { type: 'setCategoryDiscipline'; category: GraphicsCategory | ChaveDePeca; discipline?: Discipline }
  | { type: 'addProjectDiscipline'; discipline: ProjectDiscipline }
  | { type: 'updateProjectDiscipline'; id: Discipline; name?: string; color?: string }
  | { type: 'removeProjectDiscipline'; id: Discipline }
  | { type: 'addRoomTag'; planId: Id; tag: RoomTag }
  | { type: 'updateRoomTag'; planId: Id; id: Id; patch: Partial<Omit<RoomTag, 'id' | 'planId' | 'roomId'>> }
  | { type: 'removeRoomTag'; planId: Id; id: Id }
  | { type: 'setRoomReference'; id: Id; point: Vec2 | null }
  | { type: 'setRoomLabel'; id: Id; position: Vec2 | null; rotation?: number; leader?: 'auto' | 'none' | 'straight' | 'kinked' | 'crossed'; fields?: TagField[] | null; familyId?: Id | null }
  | { type: 'upsertRoomCategory'; category: RoomCategory }
  | { type: 'removeRoomCategory'; id: Id }
  | { type: 'upsertColorScheme'; scheme: ColorScheme }
  | { type: 'removeColorScheme'; id: Id }
  | FacePaintCommand
  | ({ type: 'setElementLevel' } & SetElementLevel)
  | StructuralCommand;
function transformWall(w: Wall, t: Transform, copy = false): Wall {
  const a = applyTransform(t, w.a);
  const b = applyTransform(t, w.b);
  // Espelhar inverte o lado externo: sem trocar `flipped` a pilha de camadas sairia do lado errado.
  // Espelhar também inverte o lado para o qual o arco abaulava.
  const movida = { ...w, a, b, flipped: t.kind === 'mirror' ? !w.flipped : w.flipped, sag: t.kind === 'mirror' ? -w.sag : w.sag };
  // Espelhar também troca o lado para o qual o topo se inclina (F2.11): o sinal do tilt acompanha o do sag.
  if (t.kind === 'mirror' && w.tilt) movida.tilt = -w.tilt;
  // Cópia de parede gerada pela massa não carrega `origemMassa` (ficha D2, emenda E16 item 3).
  return copy ? semOrigemMassa(movida) : movida;
}

function removeIds(p: Project, ids: Id[]): void {
  const idx = obterIndiceElementos(p);
  const doomed = new Set(ids);
  for (const id of ids) {
    const ab = idx.aberturasPorParede.get(id);
    if (ab) for (const oid of ab) doomed.add(oid);
    const regs = idx.regioesPorTerreno.get(id);
    if (regs) for (const rid of regs) doomed.add(rid);
  }
  // Peças hospedadas no que está sendo apagado ficam soltas, no lugar, mantendo a geometria e as conexões (0.2.9).
  soltarPecasDeHospedeirosExcluidos(p, [...doomed]);
  // Trepadeira some com a parede; planta e espalhamento apoiados numa laje apagada voltam ao terreno (0.3.0).
  for (const id of vegetacaoDependenteDe(p, doomed)) doomed.add(id);
  soltarVegetacaoDeHospedeiros(p, doomed);
  unlinkFootingsOfDeletedColumns(p, doomed);
  const vigasApagadas = [...doomed].filter((id) => isBeam(p.elements[id]));
  const vigasRemovidas = vigasApagadas.map((id) => p.elements[id]).filter(isBeam);
  for (const id of doomed) {
    const e = p.elements[id];
    if (isSlab(e) && e.grupoLancamento !== undefined) marcarGrupoNoLoteAcompanhamento(e.grupoLancamento);
  }
  if (vigasApagadas.length > 0) soltarLajesDeVigas(p, doomed);
  for (const id of doomed) delete p.elements[id];
  if (vigasApagadas.length > 0) limparApoiosDasVigas(p, vigasApagadas);
  if (vigasRemovidas.length > 0) acompanharVigasAlteradas(p, vigasRemovidas);
  removerMembrosExcluidos(p, doomed);
  prunePluginElementData(p, doomed);
}
/**
 * Ids novos dos componentes do croqui na cópia, com os mesmos prefixos do Copiar/Colar (escada 'r'/'p', rampa 'rc').
 * Sem isso a cópia repetiria os ids dos lances/patamares e a edição do croqui acertaria o elemento original.
 * Só roda no caminho com `idMap` (cópia): mover/girar/espelhar mantém os componentes como estão.
 */
function remintComponents<E extends Stair | Ramp>(e: E, mint: (prefix: string) => Id): E {
  const prefix = e.kind === 'stair' ? (c: StairRun | StairLanding): string => (c.kind === 'run' ? 'r' : 'p') : (): string => 'rc';
  return { ...e, components: e.components.map((c) => ({ ...c, id: mint(prefix(c)) })) };
}

/** Move/gira/espelha cada elemento do tipo pedido (mesmo padrão para piso, laje, telhado, escada e ambiente). */
function transformEach<E extends Element>(
  p: Project,
  c: Extract<Command, { type: 'transform' }>,
  pred: (e: Element | undefined) => e is E,
  map: (e: E, t: Transform) => E,
  /** Ajuste só da cópia (ex.: ids novos dos componentes do croqui); a transformação sem cópia não passa por aqui. */
  onCopy?: (e: E, novoId: Id) => E,
): void {
  const idMap = c.copy?.idMap;
  for (const e of c.ids.map((id) => p.elements[id]).filter(pred)) {
    const next = map(e, c.transform);
    if (idMap) {
      const nid = idMap[e.id];
      if (nid) p.elements[nid] = { ...(onCopy ? onCopy(next, nid) : next), id: nid, order: p.nextOrder++ } as E;
    } else {
      p.elements[e.id] = next;
    }
  }
}

function applyTransformCmd(p: Project, c: Extract<Command, { type: 'transform' }>): void {
  const idMap = c.copy?.idMap;
  // A trepadeira mora numa face da parede: mover/girar/espelhar uma trepadeira sozinha leva a parede hospedeira junto
  // (como a cópia leva a parede do mesmo jeito); a face vira no espelho para continuar do mesmo lado físico.
  const ids = [...c.ids];
  if (!idMap) {
    const vistos = new Set(ids);
    for (const id of c.ids) {
      const e = p.elements[id];
      if (!isTrepadeira(e)) continue;
      if (!p.elements[e.hostId] || !isWall(p.elements[e.hostId]) || vistos.has(e.hostId)) continue;
      vistos.add(e.hostId);
      ids.push(e.hostId);
    }
  }
  const cmd: Extract<Command, { type: 'transform' }> = ids.length === c.ids.length ? c : { ...c, ids };
  const lajesTransformadas = idMap ? undefined : new Set(cmd.ids.filter((id) => isSlab(p.elements[id])));
  const vigasTransformadas = idMap ? undefined : new Set(cmd.ids.filter((id) => isBeam(p.elements[id])));
  const vigasAntesTransform = idMap
    ? []
    : cmd.ids.map((id) => p.elements[id]).filter(isBeam).map((b) => ({ ...b }));
  const vigasCopiadas = idMap ? new Set(cmd.ids.filter((id) => idMap[id] !== undefined && isBeam(p.elements[id]))) : undefined;
  const grupoDeCopia = idMap ? criadorDeGruposDeCopia(p) : undefined;
  if (!idMap) ajustarLinhasDeGrupos(p, cmd.ids, cmd.transform);
  transformEach(p, cmd, isRoof, transformRoof);
  transformEach(p, cmd, isTerrain, transformTerrain);
  transformEach(p, cmd, isTerrainRegion, transformTerrainRegion);
  transformEach(p, cmd, isLot, transformLot);
  transformEach(p, cmd, isMass, transformMass);
  transformEach(p, cmd, isStair, transformStair, (s) => remintComponents(s, (prefix) => newId(prefix)));
  transformEach(p, cmd, isRamp, transformRamp, (r) => remintComponents(r, (prefix) => newId(prefix)));
  transformEach(
    p,
    cmd,
    isSlab,
    // A cópia guarda antes o ângulo atual da viga de referência: é ele que vale se a viga não for copiada junto.
    (s, t) => transformSlab(idMap && s.direcaoArmadura ? { ...s, direcaoArmadura: direcaoComReserva(p, s)! } : s, t, !!idMap),
    idMap
      ? (s, nid) => {
          const copia: Slab = { ...s };
          if (s.direcaoArmadura) copia.direcaoArmadura = direcaoNaCopia(s.direcaoArmadura, idMap);
          if (s.apoiosBorda) {
            copia.apoiosBorda = remapearApoiosDeCopia(s.apoiosBorda, (vigaId) =>
              vigasCopiadas?.has(vigaId) ? idMap[vigaId] : undefined,
            );
          }
          if (s.armadurasApoio) {
            copia.armadurasApoio = s.armadurasApoio
              .map((a) => {
                const item: typeof a = { ...a };
                if (a.vigaId !== undefined) {
                  const novaViga = vigasCopiadas?.has(a.vigaId) ? idMap[a.vigaId] : undefined;
                  if (!novaViga) return null;
                  item.vigaId = novaViga;
                }
                if (a.vizinhoId !== undefined) {
                  const novoVizinho = idMap[a.vizinhoId];
                  if (novoVizinho !== undefined) item.vizinhoId = novoVizinho;
                }
                return item;
              })
              .filter((a): a is NonNullable<typeof a> => a !== null);
          }
          if (s.grupoLancamento !== undefined && grupoDeCopia) copia.grupoLancamento = grupoDeCopia(s.grupoLancamento, nid);
          if (copia.grupoLancamento !== undefined) marcarGrupoNoLoteAcompanhamento(copia.grupoLancamento);
          return copia;
        }
      : undefined,
  );
  transformEach(p, cmd, isCad, (cad, t) => transformCad(cad, t, !!idMap));
  // A cópia de um componente nasce solta: o conjunto do original não a conhece (`membros`), então o `groupId` não pode ir junto.
  transformEach(p, cmd, isFurniture, transformFurniture);
  transformEach(p, cmd, isComponent, transformComponent, ({ groupId: _grupo, ligacoes: _ligacoes, ...solto }) => solto);
  transformEach(p, cmd, isFloor, (f, t) => transformFloor(f, t, !!idMap));
  transformEach(p, cmd, isCeiling, (f, t) => transformCeiling(f, t, !!idMap));
  transformEach(p, cmd, isColumn, transformColumn);
  transformEach(p, cmd, isBeam, transformBeam);
  if (!idMap) ajustarApoiosAposTransformar(p, lajesTransformadas!, vigasTransformadas!);
  transformEach(
    p,
    cmd,
    isFooting,
    transformFooting,
    idMap ? (f) => ({ ...f, columnId: f.columnId && idMap[f.columnId] ? idMap[f.columnId] : f.columnId }) : undefined,
  );
  transformEach(p, cmd, isPile, transformPile);
  syncLinkedFootingsOnTransform(p, cmd);
  transformEach(p, cmd, isBrise, transformBrise);
  transformEach(p, cmd, isPlanta, transformPlanta);
  transformEach(p, cmd, isEspalhamento, transformEspalhamento);
  transformEach(p, cmd, isTrepadeira, (t, tr) => {
    const next = transformTrepadeira(t, tr);
    if (!idMap) return next;
    const novoHost = idMap[t.hostId];
    return novoHost ? { ...next, hostId: novoHost } : next;
  });
  transformEach(p, cmd, isRoom, (r, t) => ({
    ...r,
    point: applyTransform(t, r.point),
    ...(r.referencePoint ? { referencePoint: applyTransform(t, r.referencePoint) } : {}),
    ...(r.labelPosition ? { labelPosition: applyTransform(t, r.labelPosition) } : {}),
    ...(r.labelRotation !== undefined || t.kind === 'rotate' || t.kind === 'mirror'
      ? { labelRotation: t.kind === 'mirror' ? -(r.labelRotation ?? 0) : (r.labelRotation ?? 0) + (t.kind === 'rotate' ? (t.angle * 180) / Math.PI : 0) }
      : {}),
  }));
  transformarGuardaCorpos(p, cmd);
  const walls = cmd.ids.map((id) => p.elements[id]).filter(isWall);
  const wallIds = new Set(walls.map((w) => w.id));
  for (const w of walls) {
    const next = transformWall(w, cmd.transform, !!idMap);
    if (idMap) {
      const nid = idMap[w.id];
      if (!nid) continue;
      p.elements[nid] = { ...next, id: nid, order: p.nextOrder++ };
    } else {
      p.elements[w.id] = next;
    }
  }
  // Cortina embutida (§8.4, regra 3): acompanha o hospedeiro (espelho inverte o offset; cópia leva a cortina junto).
  transformarHospedados(p, cmd.transform.kind === 'mirror', cmd.ids, idMap);
  // Peças hospedadas (0.2.9): a face escolhida é mantida no espelho; na cópia, só continua hospedada se o hospedeiro também foi.
  transformarPecasHospedadas(p, cmd.transform, cmd.ids, idMap);
  if (!idMap) {
    // Espelhar troca a face para onde a folha abre (`flipFacing`); a mão da dobradiça (`flipHand`) fica.
    // Só as aberturas das paredes realmente transformadas mudam.
    if (cmd.transform.kind === 'mirror') {
      const idx = obterIndiceElementos(p);
      for (const wid of wallIds) {
        const abs = idx.aberturasPorParede.get(wid);
        if (abs) {
          for (const oid of abs) {
            const o = p.elements[oid];
            if (isOpening(o)) p.elements[oid] = { ...o, flipFacing: !o.flipFacing };
          }
        }
        const treps = idx.trepadeirasPorParede.get(wid);
        if (treps) {
          for (const tid of treps) {
            if (cmd.ids.includes(tid)) continue;
            const t = p.elements[tid];
            if (isTrepadeira(t)) p.elements[tid] = { ...t, face: t.face === 'a' ? 'b' : 'a' };
          }
        }
      }
    }
    acompanharTransformacaoVigas(p, cmd.ids, vigasAntesTransform, { espelhado: cmd.transform.kind === 'mirror' });
    return;
  }
  // Cópia: leva as aberturas hospedadas junto, no mesmo deslocamento.
  const idxCopia = obterIndiceElementos(p);
  for (const w of walls) {
    const nw = idMap[w.id];
    if (!nw) continue;
    const abs = idxCopia.aberturasPorParede.get(w.id);
    if (!abs) continue;
    for (const oid of abs) {
      const o = p.elements[oid];
      if (!isOpening(o)) continue;
      const nid = idMap[o.id];
      if (!nid) continue;
      p.elements[nid] = { ...o, id: nid, hostId: nw, flipHand: o.flipHand, flipFacing: cmd.transform.kind === 'mirror' ? !o.flipFacing : o.flipFacing };
    }
  }
  // Elementos estruturais copiados: a armadura própria é clonada e a marca recebe uma sugestão nova e única.
  aplicarMarcaEArmaduraDeCopia(
    p,
    cmd.ids.flatMap((originalId) => {
      const copiaId = idMap[originalId];
      return copiaId ? [{ originalId, copiaId }] : [];
    }),
  );
}

/** Comandos que podem mudar o comprimento ou a altura de uma parede cortina (§4.9: aparar, estender, altura, nível). */
const COMANDOS_DE_GEOMETRIA = new Set<Command['type']>([
  'setWallEnds',
  'updateElements',
  'setElementLevel',
  'upsertLevel',
  'deleteLevel',
  // Telhado, piso e laje (e os tipos deles) mudam o topo de uma cortina anexada: a grade acompanha, as chaves se regravam.
  'addRoof',
  'addSlab',
  'splitSlabByBeams',
  'addFloor',
  'deleteElements',
  'upsertRoofType',
  'upsertSlabType',
  'upsertFloorType',
]);

/**
 * Aplica um comando ao projeto (único ponto de escrita, docs/01 §5). Depois de um comando que muda L ou H de uma
 * parede cortina, as sobrescritas são remapeadas e regravadas no mesmo passo de desfazer (decisão 0056, §4.4).
 */
export function applyCommand(p: Project, c: Command, lang: Lang = 'pt'): void {
  // Resíduo de junção: só o comando externo (um lote conta como um) limpa, depois de todos os filhos moverem as pontas.
  const antes = profundidadeComando === 0 && movesWallEnds(c) ? snapshotEnds(p, c) : null;
  profundidadeComando++;
  try {
    applyCommandCortinas(p, c, lang);
  } finally {
    profundidadeComando--;
  }
  if (antes) clearJoinResidue(p, antes);
  // O próximo comando do mesmo rascunho (lote, transação) já não pode ler os valores de antes deste.
  marcarRascunhoUsado(p);
}

let profundidadeComando = 0;

/** Ids base e as peças hospedadas neles (recursivo, hospedeiro-tipo-componente) que precisam rever a pose. */
function comPecasDependentes(p: Project, base: Iterable<Id>): Set<Id> {
  return coletarPecasDependentes(p, base);
}

function applyCommandCortinas(p: Project, c: Command, lang: Lang): void {
  // Inserir um componente livre não altera paredes, cortinas embutidas nem peças hospedadas de outros: evitar a varredura
  // do projeto inteiro em cada inserção (projeto grande continua instantâneo).
  if (c.type === 'addComponent' && c.component.hospedeiro === undefined) {
    applyCommandBase(p, c, lang);
    return;
  }
  // Redes MEP (conectar/desconectar/sistema) só mexem em ligações e sistemas. Desconectar e mexer no sistema não mudam a
  // pose de peça hospedada nem a geometria de parede/cortina; conectar pode propagar bitola a uma das duas instâncias
  // ligadas, então reaproveita a pose delas (e só delas) quando são peças hospedadas. Evita varrer e re-resolver o projeto
  // inteiro a cada união de trecho num projeto grande.
  if (c.type === 'disconnectComponents' || c.type === 'setSistemaDasConexoes' || c.type === 'renameMepSystem') {
    applyCommandBase(p, c, lang);
    return;
  }
  if (c.type === 'connectComponents') {
    applyCommandBase(p, c, lang);
    const base: Id[] = [];
    for (const id of [c.a, c.b]) {
      const e = p.elements[id];
      if (e?.kind === 'component' && e.hospedeiro !== undefined) base.push(id);
    }
    if (base.length > 0) sincronizarPecasHospedadas(p, comPecasDependentes(p, base));
    return;
  }
  // Alterar a família de um componente só muda a pose de peça hospedada se a própria peça usar essa família (largura/modelo);
  // sem peça hospedada dessa família nada a recalcular (e nenhuma cortina depende de família de componente).
  if (c.type === 'upsertFamily') {
    applyCommandBase(p, c, lang);
    const base: Id[] = [];
    for (const e of Object.values(p.elements)) {
      if (e?.kind === 'component' && e.hospedeiro !== undefined && e.familyId === c.family.id) base.push(e.id);
    }
    if (base.length > 0) sincronizarPecasHospedadas(p, comPecasDependentes(p, base));
    return;
  }
  // Atualizar um componente só pode mudar a pose dele próprio (se for peça hospedada) e das peças hospedadas nele como
  // hospedeiro-tipo-componente; nenhuma parede/cortina é componente. Sincroniza só esse conjunto em vez do projeto inteiro.
  if (c.type === 'updateComponent') {
    applyCommandBase(p, c, lang);
    sincronizarPecasHospedadas(p, comPecasDependentes(p, [c.id]));
    return;
  }
  // Lote de poses de componentes (mover/copiar/girar/espelhar 500 pontos): aplica direto no rascunho e sincroniza as peças
  // hospedadas UMA vez. Passar cada subcomando pelo pipeline completo fazia 500 varreduras do projeto inteiro (O(n²)).
  if (c.type === 'batch' && c.commands.length > 1 && c.commands.every((sub) => sub.type === 'updateComponent')) {
    for (const sub of c.commands) if (sub.type === 'updateComponent') applyComponentCommand(p, sub);
    if (!c.commands.every(preservaRelacoes)) marcarRelacoesMudaram(p);
    if (temPecaHospedada(p)) sincronizarPecasHospedadas(p);
    return;
  }
  // Elementos apagados por comandos próprios (não `deleteElements`) também levam os dados de plugin junto.
  const removedId = c.type === 'removeCeiling' || c.type === 'removeRoom' || c.type === 'deleteGuardaCorpo' || c.type === 'deleteFurniture' ? c.id : undefined;
  if (c.type === 'transform' && !c.copy?.idMap) {
    const idx = obterIndiceElementos(p);
    const temPeca = idx.pecasHospedadas.length > 0;
    const temCortina = idx.cortinasEmbutidas.length > 0;
    applyCommandBase(p, c, lang);
    if (temCortina) {
      sincronizarCortinasEmbutidas(p);
      // A sincronização moveu paredes fora de `ids`: o resíduo de junção tem de ler as posições novas.
      marcarRascunhoUsado(p);
    }
    if (temPeca) {
      const dep = coletarPecasDependentes(p, c.ids);
      if (dep.size > c.ids.length || c.ids.some((id) => {
        const e = p.elements[id];
        return isComponent(e) && e.hospedeiro !== undefined;
      })) {
        sincronizarPecasHospedadas(p, dep);
      }
    }
    return;
  }
  if (c.type === 'deleteElements') {
    const idx = obterIndiceElementos(p);
    const antes = idx.cortinas.length > 0 ? dimensoesCortinas(p) : null;
    const temCortina = idx.cortinasEmbutidas.length > 0;
    // As dependentes saem do índice de antes de apagar; as apagadas são puladas na sincronização.
    const dep = idx.pecasHospedadas.length > 0 ? coletarPecasDependentes(p, c.ids) : null;
    applyCommandBase(p, c, lang);
    if (temCortina) sincronizarCortinasEmbutidas(p);
    if (antes && antes.size > 0) ajustarCortinasAlteradas(p, antes);
    if (dep && dep.size > 0) sincronizarPecasHospedadas(p, dep);
    return;
  }
  // Cortina embutida (§8.1) e peças hospedadas (0.2.9): depois de qualquer comando, a posição volta a vir do hospedeiro
  // (e as órfãs de hospedeiro apagado ficam soltas). Sem cortina nem peça, o caminho é o de sempre.
  const temPeca = temPecaHospedada(p);
  const mudaPecas = c.type === 'addComponent' || c.type === 'batch';
  if (!COMANDOS_DE_GEOMETRIA.has(c.type) && !temCortinaEmbutida(p) && !temPeca && !mudaPecas) {
    applyCommandBase(p, c, lang);
    if (removedId !== undefined && !p.elements[removedId]) prunePluginElementData(p, [removedId]);
    return;
  }
  const antes = dimensoesCortinas(p);
  applyCommandBase(p, c, lang);
  if (removedId !== undefined && !p.elements[removedId]) prunePluginElementData(p, [removedId]);
  sincronizarCortinasEmbutidas(p);
  if (antes.size > 0) ajustarCortinasAlteradas(p, antes);
  if (temPeca || temPecaHospedada(p)) sincronizarPecasHospedadas(p);
}

function applyCommandBase(p: Project, c: Command, lang: Lang): void {
  aplicarNoRascunho(p, c, lang);
  if (!preservaRelacoes(c)) marcarRelacoesMudaram(p);
}

function aplicarNoRascunho(p: Project, c: Command, lang: Lang): void {
  if (applyFacePaintCommand(p, c) || (c.type === 'splitSlabByBeams' && applyLajePaineisCommand(p, c, lang)) || applyStructuralCommand(p, c, lang) || applyPluginContentCommand(p, c, lang) || applyCeilingCommand(p, c, lang) || applyRoomCommand(p, c, lang) || applyAreaPlanCommand(p, c, lang) || applyPlanViewCommand(p, c, lang) || applyProjectionCommand(p, c, lang) || applyOutlineCommand(p, c, lang) || applyCopyLinkCommand(p, c) || applyGuardaCorpoCommand(p, c, lang) || applyBriseCommand(p, c, lang) || applyVegetacaoCommand(p, c, lang) || applyMassCommand(p, c, lang) || applyTerrainCommand(p, c, lang) || applyLotCommand(p, c, lang) || applyCurtainCommand(p, c, lang) || applyCurtainOpeningCommand(p, c, lang) || applyFurnitureCommand(p, c, lang) || applySobreposicaoCommand(p, c, lang) || applyCurtainHostCommand(p, c, lang)) return;
  switch (c.type) {
    case 'addWall': {
      if (c.wall.tilt !== undefined) {
        const issue = wallTiltIssue(p, c.wall, c.wall.tilt, lang);
        if (issue) throw new Error(issue);
      }
      p.elements[c.wall.id] = { ...c.wall, order: p.nextOrder++ };
      break;
    }
    case 'addCadDrawing':
      p.elements[c.cad.id] = { ...c.cad, order: p.nextOrder++ };
      break;
    case 'updateCadDrawing': {
      const e = p.elements[c.id];
      if (!isCad(e)) throw new Error(t(lang, 'md_cmd_not_cad', { id: c.id }));
      p.elements[c.id] = { ...e, ...c.patch };
      break;
    }
    case 'addGeneric': {
      const next: Generic = { ...c.generic, order: p.nextOrder };
      const issue = genericIssue(next, p.levels);
      if (issue) throw new Error(issue);
      p.elements[c.generic.id] = next;
      p.nextOrder++;
      break;
    }
    case 'updateGeneric': {
      const e = p.elements[c.id];
      if (!isGeneric(e)) throw new Error(t(lang, 'md_cmd_generic_missing', { id: c.id }));
      const next: Generic = { ...e, ...c.patch, id: e.id, kind: 'generic', order: e.order };
      const issue = genericIssue(next, p.levels);
      if (issue) throw new Error(issue);
      p.elements[c.id] = next;
      break;
    }
    case 'addFloor': {
      if (c.floor.boundary.length < 3) throw new Error(t(lang, 'md_cmd_floor_min_points'));
      if (!p.floorTypes[c.floor.typeId]) throw new Error(t(lang, 'md_cmd_floor_type_missing'));
      p.elements[c.floor.id] = { ...c.floor, order: p.nextOrder++ };
      break;
    }
    case 'upsertFloorType': p.floorTypes[c.floorType.id] = comTerminoValido(c.floorType); break;
    case 'deleteFloorType': {
      if (Object.values(p.elements).some((e) => isFloor(e) && e.typeId === c.id)) throw new Error(t(lang, 'md_cmd_type_in_use'));
      if (Object.keys(p.floorTypes).length <= 1) throw new Error(t(lang, 'md_cmd_last_floor_type'));
      delete p.floorTypes[c.id];
      break;
    }
    case 'addSlab': {
      if (c.slab.boundary.length < 3) throw new Error(t(lang, 'md_cmd_slab_min_points'));
      if (!p.slabTypes[c.slab.typeId]) throw new Error(t(lang, 'md_cmd_slab_type_missing'));
      {
        const erro = validarCamposArmaduraApoioLaje(c.slab as { armadurasApoio?: unknown; armaduraBalanco?: unknown });
        if (erro) throw new Error(erro);
      }
      p.elements[c.slab.id] = { ...c.slab, order: p.nextOrder++ };
      if (c.slab.grupoLancamento !== undefined) marcarGrupoNoLoteAcompanhamento(c.slab.grupoLancamento);
      break;
    }
    case 'upsertSlabType': p.slabTypes[c.slabType.id] = comTerminoValido(c.slabType); break;
    case 'deleteSlabType': {
      if (Object.values(p.elements).some((e) => isSlab(e) && e.typeId === c.id)) throw new Error(t(lang, 'md_cmd_type_in_use'));
      if (Object.keys(p.slabTypes).length <= 1) throw new Error(t(lang, 'md_cmd_last_slab_type'));
      delete p.slabTypes[c.id];
      break;
    }
    case 'addRoof': {
      if (c.roof.boundary.length < 3) throw new Error(t(lang, 'md_cmd_roof_min_points'));
      if (!p.roofTypes[c.roof.typeId]) throw new Error(t(lang, 'md_cmd_roof_type_missing'));
      p.elements[c.roof.id] = { ...c.roof, order: p.nextOrder++ };
      break;
    }
    case 'upsertRoofType':
      p.roofTypes[c.roofType.id] = c.roofType;
      break;
    case 'deleteRoofType': {
      if (Object.values(p.elements).some((e) => isRoof(e) && e.typeId === c.id)) throw new Error(t(lang, 'md_cmd_type_in_use'));
      if (Object.keys(p.roofTypes).length <= 1) throw new Error(t(lang, 'md_cmd_last_roof_type'));
      delete p.roofTypes[c.id];
      break;
    }
    case 'addStair': {
      if (!p.stairTypes[c.stair.typeId]) throw new Error(t(lang, 'md_cmd_stair_type_missing'));
      p.elements[c.stair.id] = { ...c.stair, order: p.nextOrder++ };
      break;
    }
    case 'upsertStairType': {
      const issue = stairTypeIssue(c.stairType, lang);
      if (issue) throw new Error(issue);
      p.stairTypes[c.stairType.id] = c.stairType;
      break;
    }
    case 'deleteStairType': {
      if (Object.values(p.elements).some((e) => isStair(e) && e.typeId === c.id)) throw new Error(t(lang, 'md_cmd_type_in_use'));
      if (Object.keys(p.stairTypes).length <= 1) throw new Error(t(lang, 'md_cmd_last_stair_type'));
      delete p.stairTypes[c.id];
      break;
    }
    case 'addPool': {
      p.poolTypes ??= Object.fromEntries(poolTypes(lang).map((t) => [t.id, t]));
      if (!p.poolTypes[c.pool.typeId]) throw new Error(t(lang, 'md_cmd_pool_type_missing'));
      p.elements[c.pool.id] = { ...c.pool, order: p.nextOrder++ };
      break;
    }
    case 'updatePool': {
      const el = p.elements[c.id];
      if (!isPool(el)) throw new Error(t(lang, 'md_cmd_pool_missing'));
      p.elements[c.id] = { ...el, ...c.patch };
      break;
    }
    case 'upsertPoolType': p.poolTypes ??= Object.fromEntries(poolTypes(lang).map((t) => [t.id, t])); p.poolTypes[c.poolType.id] = c.poolType; break;
    case 'deletePoolType': {
      p.poolTypes ??= Object.fromEntries(poolTypes(lang).map((t) => [t.id, t]));
      if (Object.values(p.elements).some((e) => isPool(e) && e.typeId === c.id)) throw new Error(t(lang, 'md_cmd_type_in_use'));
      if (Object.keys(p.poolTypes).length <= 1) throw new Error(t(lang, 'md_cmd_last_pool_type'));
      delete p.poolTypes[c.id];
      break;
    }
    case 'addRamp': {
      const typeId = idCatalogoNeutro(c.ramp.typeId);
      if (!p.rampTypes[typeId]) throw new Error(t(lang, 'md_cmd_ramp_type_missing'));
      p.elements[c.ramp.id] = { ...c.ramp, typeId, order: p.nextOrder++ };
      break;
    }
    case 'upsertRampType': {
      const rampType = {
        ...c.rampType,
        id: idCatalogoNeutro(c.rampType.id),
        normProfile: perfilNormaRampaNeutro(c.rampType.normProfile) as RampType['normProfile'],
      };
      const issue = rampTypeIssue(rampType, lang);
      if (issue) throw new Error(issue);
      p.rampTypes[rampType.id] = rampType; break;
    }
    case 'deleteRampType': {
      const id = idCatalogoNeutro(c.id);
      if (Object.values(p.elements).some((e) => isRamp(e) && idCatalogoNeutro(e.typeId) === id)) throw new Error(t(lang, 'md_cmd_type_in_use'));
      if (Object.keys(p.rampTypes).length <= 1) throw new Error(t(lang, 'md_cmd_last_ramp_type'));
      delete p.rampTypes[id]; break;
    }
    case 'addOpening': {
      const host = p.elements[c.opening.hostId];
      if (!isWall(host)) throw new Error(t(lang, 'md_cmd_opening_host_required'));
      p.elements[c.opening.id] = { ...c.opening, offset: clampOffset(p, c.opening, host) };
      break;
    }
    case 'setWallTilt': {
      const walls = c.ids.map((id) => p.elements[id]).filter(isWall);
      for (const w of walls) {
        const issue = wallTiltIssue(p, w, c.tilt, lang);
        if (issue) throw new Error(issue);
      }
      for (const w of walls) {
        if (c.tilt === 0) delete w.tilt;
        else w.tilt = c.tilt;
      }
      break;
    }
    case 'alignTiltOfChain': {
      const walls = c.items.map((i) => ({ w: p.elements[i.id], tilt: i.tilt })).filter((x): x is { w: Wall; tilt: number } => isWall(x.w));
      if (walls.length === 0) throw new Error(t(lang, 'md_cmd_tilt_invalid'));
      for (const { w, tilt } of walls) {
        const issue = wallTiltIssue(p, w, tilt, lang);
        if (issue) throw new Error(issue);
      }
      for (const { w, tilt } of walls) {
        if (tilt === 0) delete w.tilt;
        else w.tilt = tilt;
      }
      break;
    }
    case 'setOpeningPlane': {
      if (c.plano !== null && !isOpeningPlane(c.plano)) throw new Error(t(lang, 'md_cmd_plane_invalid'));
      for (const id of c.ids) {
        const o = p.elements[id];
        if (!isOpening(o)) continue;
        if (c.plano === null) delete o.plano;
        else o.plano = c.plano;
      }
      break;
    }
    case 'updateElements': {
      if ('negativasApoio' in c.patch) {
        const erro = validarNegativasApoio((c.patch as { negativasApoio?: unknown }).negativasApoio);
        if (erro) throw new Error(erro);
      }
      if ('armaduraPosicoes' in c.patch) validarArmaduraPosicoes((c.patch as { armaduraPosicoes?: unknown }).armaduraPosicoes, 'elemento');
      {
        const erroApoio = validarCamposArmaduraApoioLaje(c.patch as { armadurasApoio?: unknown; armaduraBalanco?: unknown });
        if (erroApoio) throw new Error(erroApoio);
      }
      if ('direcaoArmadura' in c.patch) {
        const erro = issueDirecaoArmadura(c.patch.direcaoArmadura);
        if (erro) throw new Error(erro);
      }
      const patchMarcaFixa = (c.patch as { marcaFixa?: unknown }).marcaFixa;
      if (patchMarcaFixa !== undefined && typeof patchMarcaFixa !== 'boolean') throw new Error('Marca fixa deve ser booleana.');
      const patchW = c.patch as Partial<Wall>;
      if ('tilt' in patchW || 'topProfile' in patchW || 'sag' in patchW) {
        for (const id of c.ids) {
          const e = p.elements[id];
          if (!isWall(e)) continue;
          const next = { ...e, ...patchW };
          const issue = wallTiltIssue(p, next, wallTiltOf(next), lang);
          if (issue) throw new Error(issue);
        }
      }
      const ends = wallEndsPatchOf(c.patch as Partial<Wall>);
      const movesEnds = changesWallEnds(c.patch as Partial<Wall>);
      const colMoves = 'at' in c.patch || 'rotation' in c.patch;
      const prevCols = new Map<Id, { at: Vec2; rotation: number }>();
      const vigasAlteradas: Id[] = [];
      const vigasAntes: Beam[] = [];
      const vigasParaRecalcular: Id[] = [];
      for (const id of c.ids) {
        const e = p.elements[id];
        if (!e) continue;
        if (colMoves && isColumn(e)) prevCols.set(id, { at: { ...e.at }, rotation: e.rotation });
        if (movesEnds && isWall(e)) {
          const next = { ...e, ...c.patch } as Wall;
          rehostOpenings(p, e, next, ends);
          rehostPecasHospedadas(p, e, next, ends);
          p.elements[id] = next;
          continue;
        }
        if (isBeam(e)) {
          const pb = c.patch as Partial<Beam>;
          const mudouViga =
            ('a' in c.patch && (!pb.a || e.a.x !== pb.a.x || e.a.y !== pb.a.y)) ||
            ('b' in c.patch && (!pb.b || e.b.x !== pb.b.x || e.b.y !== pb.b.y)) ||
            ('sag' in c.patch && (pb.sag ?? 0) !== (e.sag ?? 0)) ||
            ('levelId' in c.patch && pb.levelId !== e.levelId);
          if (mudouViga) vigasAlteradas.push(id);
          const mudouGeomViga =
            mudouViga ||
            ('typeId' in c.patch && pb.typeId !== undefined && pb.typeId !== e.typeId) ||
            ('justify' in c.patch && pb.justify !== undefined && pb.justify !== e.justify) ||
            ('zOffset' in c.patch && pb.zOffset !== undefined && pb.zOffset !== e.zOffset);
          if (mudouGeomViga) {
            vigasAntes.push({ ...e, a: { ...e.a }, b: { ...e.b } });
            vigasParaRecalcular.push(id);
          }
        }
        let next = { ...e, ...c.patch } as Element;
        if (isSlab(e) && isSlab(next)) {
          const ps = c.patch as Partial<Slab>;
          const contornoMudou =
            'boundary' in c.patch &&
            (!ps.boundary || ps.boundary.length !== e.boundary.length || ps.boundary.some((q, i) => q.x !== e.boundary[i]!.x || q.y !== e.boundary[i]!.y));
          const furosMudaram =
            'holes' in c.patch &&
            (!ps.holes ||
              ps.holes.length !== e.holes.length ||
              ps.holes.some((h, i) => {
                const old = e.holes[i];
                return !old || h.length !== old.length || h.some((q, j) => q.x !== old[j]!.x || q.y !== old[j]!.y);
              }));
          const nivelMudou = 'levelId' in c.patch && ps.levelId !== e.levelId;
          if (contornoMudou) {
            if (!('apoiosBorda' in c.patch)) {
              const { apoiosBorda: _apoios, ...semApoios } = next;
              next = semApoios as Slab;
            } else {
              next = sanitizarApoiosBordaLaje(p, next);
            }
            if (!('direcaoArmadura' in c.patch)) next = acompanharBorda(e, next);
            next = sanitizarApoiosBordaLaje(p, next);
          } else if (nivelMudou || 'apoiosBorda' in c.patch) {
            next = sanitizarApoiosBordaLaje(p, next);
          }
          if ((contornoMudou || furosMudaram) && e.grupoLancamento !== undefined && e.contornoEditado !== true) {
            next = { ...(next as Slab), contornoEditado: true };
          }
          if (contornoMudou || furosMudaram || ('grupoLancamento' in c.patch)) {
            if (e.grupoLancamento !== undefined) marcarGrupoNoLoteAcompanhamento(e.grupoLancamento);
            const grupoNovo = (next as Slab).grupoLancamento;
            if (grupoNovo !== undefined) marcarGrupoNoLoteAcompanhamento(grupoNovo);
          }
        }
        p.elements[id] = next;
      }
      if (vigasAlteradas.length > 0) limparApoiosDasVigas(p, vigasAlteradas);
      if (vigasAntes.length > 0 || vigasParaRecalcular.length > 0) {
        const depois = vigasParaRecalcular.map((id) => p.elements[id]).filter(isBeam);
        acompanharVigasAlteradas(p, [...vigasAntes, ...depois]);
      }
      syncLinkedFootingsOnColumnPatch(p, c.ids, prevCols);
      for (const id of c.ids) {
        const e = p.elements[id];
        if (isOpening(e)) {
          const host = p.elements[e.hostId];
          if (isWall(host)) e.offset = clampOffset(p, e, host);
        }
      }
      break;
    }
    case 'setWallEnds': {
      const w = p.elements[c.id];
      if (!isWall(w)) break;
      const patch: WallEndsPatch = {};
      if (c.a) patch.a = c.a;
      if (c.b) patch.b = c.b;
      const next = { ...w, ...patch };
      rehostOpenings(p, w, next, patch);
      rehostPecasHospedadas(p, w, next, patch);
      w.a = next.a;
      w.b = next.b;
      break;
    }
    case 'setJoin':
      for (const e of c.ends) {
        const w = p.elements[e.wallId];
        if (!isWall(w)) continue;
        if (e.end === 'a') w.joinStart = { ...c.config };
        else w.joinEnd = { ...c.config };
      }
      break;
    case 'transform':
      applyTransformCmd(p, c);
      break;
    case 'splitWall':
      splitWall(p, c, lang);
      for (const level of p.levels) if (level.tags?.length) level.tags = level.tags.filter((tag) => Boolean(p.elements[tag.hostId]));
      prunePlanElementTags(p);
      break;
    case 'deleteElements':
      removeIds(p, c.ids);
      dropRoomTags(p, c.ids);
      for (const level of p.levels) if (level.tags?.length) level.tags = level.tags.filter((tag) => !c.ids.includes(tag.hostId));
      prunePlanElementTags(p);
      dropOrphanViewports(p);
      break;
    case 'upsertWallType':
      // Decisão 0056 §4.1/§4.7: família fixada, camada-sombra da cortina regravada e tipo validado.
      p.wallTypes[c.wallType.id] = prepararTipoParede(p, c.wallType, lang);
      break;
    case 'deleteWallType': {
      if (Object.values(p.elements).some((e) => isWall(e) && e.typeId === c.id)) throw new Error(t(lang, 'md_cmd_type_in_use'));
      if (p.defaults.wallTypeId === c.id) throw new Error(t(lang, 'md_cmd_default_type_undeletable'));
      delete p.wallTypes[c.id];
      break;
    }
    case 'upsertMaterial':
      p.materials[c.material.id] = c.material;
      break;
    case 'upsertOpeningType': {
      const issue = openingTypeIssue(c.openingType);
      if (issue) throw new Error(issue);
      const next = withBridgedComposition(c.openingType, p.openingTypes[c.openingType.id], p.openingProfiles);
      p.openingTypes[next.id] = next;
      break;
    }
    case 'upsertLevel': {
      const i = p.levels.findIndex((l) => l.id === c.level.id);
      if (i >= 0) p.levels[i] = c.level;
      else p.levels.push(c.level);
      p.levels.sort((x, y) => x.elevation - y.elevation);
      break;
    }
    case 'deleteLevel': {
      if (p.levels.length <= 1) throw new Error(t(lang, 'md_cmd_last_level'));
      // Escada também conta pelo nível de topo explícito; o topo automático segue o nível acima e não prende o nível.
      if (Object.values(p.elements).some((e) => (hasLevel(e) && e.levelId === c.id) || (isStair(e) && e.topLevelId === c.id) || (isRamp(e) && e.topLevelId === c.id) || (isColumn(e) && e.topLevelId === c.id) || (e.kind === 'component' && e.topLevelId === c.id))) throw new Error(t(lang, 'md_cmd_level_in_use'));
      p.levels = p.levels.filter((l) => l.id !== c.id);
      dropAreaPlansOfLevel(p, c.id);
      dropPlanViewsOfLevel(p, c.id);
      limparRotasDoNivel(p, c.id);
      dropOrphanViewports(p);
      break;
    }
    case 'addDimension':
    case 'updateDimension':
    case 'removeDimension':
    case 'addText':
    case 'updateText':
    case 'removeText':
    case 'addRoomSeparator':
    case 'removeRoomSeparator':
    case 'updateRoomSeparator':
    case 'addDetailLine': case 'updateDetailLine': case 'removeDetailLine':
    case 'addDetailRegion': case 'updateDetailRegion': case 'removeDetailRegion':
    case 'addTag': case 'updateTag': case 'removeTag':
    case 'addSpot': case 'updateSpot': case 'removeSpot':
    case 'addRevisionCloud': case 'updateRevisionCloud': case 'removeRevisionCloud':
    case 'addSymbol': case 'updateSymbol': case 'removeSymbol':
      applyAnnotationCommand(p, c, lang);
      break;
    case 'addSheet':
    case 'updateSheet':
    case 'removeSheet':
    case 'addViewport':
    case 'updateViewport':
    case 'removeViewport':
    case 'setSheetOrder':
    case 'setTitleData':
    case 'setStampFields':
    case 'upsertStampTemplate':
    case 'removeStampTemplate':
    case 'upsertSheetTemplate':
    case 'removeSheetTemplate':
      applySheetCommand(p, c, lang);
      break;
    case 'ensurePluginProjectUid':
    case 'setPluginViewOverride':
    case 'clearPluginViewOverride':
    case 'setPluginData': // SUPLEMENTOS:
    case 'deletePluginData': // SUPLEMENTOS:
    case 'setElementPluginData': // SUPLEMENTOS: dados de plugin por elemento
    case 'deleteElementPluginData': // SUPLEMENTOS: dados de plugin por elemento
      applyPluginDataCommand(p, c);
      break;
    case 'addView3DPoint':
    case 'updateView3DPoint':
    case 'removeView3DPoint':
    case 'setView3DPointOrder':
      applyView3DPointCommand(p, c, lang);
      break;
    case 'addComponent':
    case 'updateComponent':
    case 'setComponentInclination':
    case 'upsertFamily':
    case 'deleteFamily':
    case 'upsertComponentGroup':
    case 'deleteComponentGroup':
    case 'moveComponentGroup':
    case 'rotateComponentGroup':
    case 'addModuloQuadro':
    case 'removeModuloQuadro':
    case 'moveModuloQuadro':
    case 'updateModuloQuadro':
    case 'setModulosQuadro':
    case 'setTrilhosQuadro':
    case 'setBarramentosQuadro':
    case 'setLigacoesQuadro':
    case 'setPentesQuadro':
    case 'setCoresLigacoesQuadro':
    case 'setFiosQuadro':
    case 'setConfigFiacaoQuadro':
    case 'connectComponents':
    case 'disconnectComponents':
    case 'setSistemaDasConexoes':
    case 'renameMepSystem':
      applyComponentCommand(p, c);
      break;
    case 'addCircuitoEletrico':
    case 'renameCircuitoEletrico':
    case 'updateCircuitoEletrico':
    case 'removeCircuitoEletrico':
    case 'assignPontoCircuito':
    case 'removePontoCircuito':
    case 'moveCircuitoEletrico':
    case 'renameQuadroEletrico':
    case 'setUsoQuadroEletrico':
      applyCircuitoCommand(p, c);
      break;
    case 'setTipoTubulacaoEdicao':
    case 'setNotaProjeto':
    case 'resetNotaProjeto':
    case 'addComandoEletrico':
    case 'updateComandoEletrico':
    case 'removeComandoEletrico':
    case 'setProximoPassoIgnorado':
    case 'setCaixaDoDispositivo':
    case 'setTabelasDimensionamento':
    case 'setEscolhaCircuito':
    case 'setConfigFiacao':
    case 'addRotaFuga':
    case 'updateRotaFuga':
    case 'removeRotaFuga':
    case 'setFiltroSistemaVista':
    case 'setPreventivoEspecificacao':
    case 'setPreventivoNotasGerais':
      applyMep029Command(p, c);
      break;
    case 'addGrid':
    case 'updateGrid':
    case 'removeGrid':
    case 'addGridType':
    case 'updateGridType':
    case 'removeGridType':
      applyGridCommand(p, c, lang);
      break;
    case 'setLevelViewRange': {
      const l = p.levels.find((x) => x.id === c.levelId);
      if (!l) throw new Error(t(lang, 'md_level_missing'));
      // Sem normalização silenciosa: um valor que quebra a ordem topo ≥ corte ≥ base ≥ profundidade é recusado.
      const next: ViewRange = { ...l.viewRange, ...c.patch };
      const issues = viewRangeIssues(next);
      if (issues.length > 0) throw new Error(issues.join(' '));
      l.viewRange = next;
      break;
    }
    case 'setDisciplineProfile':
    case 'setCategoryDiscipline':
    case 'addProjectDiscipline':
    case 'updateProjectDiscipline':
    case 'removeProjectDiscipline':
      applyDisciplineProfileCommand(p, c, lang);
      break;
    case 'addView3d':
    case 'duplicateView3d':
    case 'updateView3d':
    case 'removeView3d':
      applyView3dViewCommand(p, c, lang);
      break;
    case 'setProjectGraphics':
      applyProjectGraphics(p, c.patch, lang);
      break;
    case 'upsertLineStyle':
      applyUpsertLineStyle(p, c.style, lang);
      break;
    case 'removeLineStyle':
      applyRemoveLineStyle(p, c.id, c.reassignTo, lang);
      break;
    case 'upsertFilledRegionType':
      applyUpsertFilledRegionType(p, c.regionType, lang);
      break;
    case 'removeFilledRegionType':
      applyRemoveFilledRegionType(p, c.id, c.reassignTo, lang);
      break;
    case 'savePenSet':
      applySavePenSet(p, c.penSet, lang);
      break;
    case 'deletePenSet':
      applyDeletePenSet(p, c.id, lang);
      break;
    case 'setLevelGraphics':
      applyLevelGraphics(p, c.levelId, c.patch, lang);
      break;
    case 'resetLevelGraphics':
      resetLevelGraphics(p, c.levelId, lang);
      break;
    case 'setLevelDiscipline':
      applyLevelDiscipline(p, c.levelId, c.discipline, lang);
      break;
    case 'setView3D':
      applyView3D(p, c.patch, lang);
      break;
    case 'resetView3D':
      resetView3D(p);
      break;
    case 'setRender':
      applyRender(p, c.patch);
      break;
    case 'resetRender':
      resetRender(p);
      break;
    case 'setView3dDiscipline':
      applyView3dDiscipline(p, c.discipline, lang);
      break;
    case 'setViewHidden':
      applyViewHidden(p, c.target, c.hidden, lang);
      break;
    case 'setSectionAnnotations':
      applySectionAnnotations(p, c.sectionId, c.annotations, lang);
      break;
    case 'setSectionLevelExtent':
      applySectionLevelExtent(p, c.sectionId, c.levelId, c.extent, lang);
      break;
    case 'setSectionLevelHead':
      applySectionLevelHead(p, c.sectionId, c.levelId, c.head, lang);
      break;
    case 'setSectionGraphics':
      applySectionGraphics(p, c.patch, lang);
      break;
    case 'resetSectionGraphics':
      resetSectionGraphics(p);
      break;
    case 'setProjectName':
      p.name = c.name;
      break;
    case 'setDefaults':
      p.defaults = { ...p.defaults, ...c.patch };
      break;
    case 'setSettings':
      p.settings = { ...p.settings, ...c.patch };
      break;
    case 'setEscalasDetalhamento': {
      const escalas = normalizarEscalasDetalhamento(c.escalas, () => new Error(t(lang, 'md_cmd_viewport_scale')));
      if (escalas) p.detalhamentoEscalas = escalas;
      else delete p.detalhamentoEscalas;
      break;
    }
    case 'setEscalasDetalhamentoElemento': {
      const escalas = normalizarEscalasDetalhamento(c.escalas, () => new Error(t(lang, 'md_cmd_viewport_scale')), true);
      const mapa = { ...(p.detalhamentoEscalasPorElemento ?? {}) };
      for (const id of new Set(c.ids)) {
        if (!p.elements[id]) continue;
        if (escalas) mapa[id] = escalas;
        else delete mapa[id];
      }
      if (Object.keys(mapa).length > 0) p.detalhamentoEscalasPorElemento = mapa;
      else delete p.detalhamentoEscalasPorElemento;
      break;
    }
    case 'setConjuntosSimbolos': {
      const lista: import('./conjuntosSimbolos.ts').ConjuntoSimbolos[] = [];
      for (const item of c.conjuntos ?? []) {
        const normalizado = normalizarConjunto(item);
        if (normalizado && normalizado.origem === 'escritorio' && normalizado.id !== CONJUNTO_PADRAO_ID) lista.push(normalizado);
      }
      p.conjuntosSimbolos = lista.length === 0 ? undefined : lista;
      const ativo = p.settings.conjuntoSimbolosId;
      if (ativo !== undefined && ativo !== CONJUNTO_PADRAO_ID && !lista.some((x) => x.id === ativo)) delete p.settings.conjuntoSimbolosId;
      break;
    }
    case 'setDimensionStyle':
      p.settings = { ...p.settings, dimensionStyle: { ...(p.settings.dimensionStyle ?? {}), ...c.patch } };
      break;
    case 'upsertDimensionFamily': {
      const others = dimensionFamiliesOf(p.settings).filter((f) => f.id !== c.family.id);
      const issue = dimensionFamilyIssue(c.family, others);
      if (issue) throw new Error(issue);
      p.settings = writeDimensionFamily(p.settings, { ...c.family, name: c.family.name.trim() });
      break;
    }
    case 'removeDimensionFamily':
      p.settings = removeDimensionFamilyFrom(p.settings, c.id);
      break;
    case 'setDefaultDimensionFamily': {
      if (!dimensionFamiliesOf(p.settings).some((f) => f.id === c.id)) throw new Error(t(lang, 'md_cmd_dim_family_missing'));
      p.settings = { ...p.settings, defaultDimensionFamilyId: c.id };
      break;
    }
    case 'upsertTagFamily': {
      const others = tagFamiliesOf(p.settings, lang).filter((f) => f.id !== c.family.id);
      const issue = tagFamilyIssue(c.family, others, lang);
      if (issue) throw new Error(issue);
      p.settings = writeTagFamily(p.settings, { ...c.family, name: c.family.name.trim() });
      break;
    }
    case 'removeTagFamily':
      p.settings = removeTagFamilyFrom(p.settings, c.id);
      break;
    case 'setDefaultTagFamily': {
      if (!tagFamiliesOf(p.settings, lang).some((f) => f.id === c.id)) throw new Error(textFor(lang, 'A família de etiqueta não existe.', 'The tag family does not exist.'));
      p.settings = { ...p.settings, defaultTagFamilyId: c.id };
      break;
    }
    case 'upsertRoomLabelFamily': {
      const others = roomLabelFamiliesOf(p.settings).filter((f) => f.id !== c.family.id);
      const issue = roomLabelFamilyIssue(c.family, others);
      if (issue) throw new Error(issue);
      p.settings = writeRoomLabelFamily(p.settings, { ...c.family, name: c.family.name.trim() });
      break;
    }
    case 'removeRoomLabelFamily':
      p.settings = removeRoomLabelFamilyFrom(p.settings, c.id);
      break;
    case 'setDefaultRoomLabelFamily': {
      if (!roomLabelFamiliesOf(p.settings).some((f) => f.id === c.id)) throw new Error('A família de rótulo de ambiente não existe.');
      p.settings = { ...p.settings, defaultRoomLabelFamilyId: c.id };
      break;
    }
    case 'upsertTextFamily':
      p.settings = writeTextFamily(p.settings, { ...c.family, name: c.family.name.trim() });
      break;
    case 'removeTextFamily':
      p.settings = removeTextFamilyFrom(p.settings, c.id);
      break;
    case 'setDefaultTextFamily':
      p.settings = { ...p.settings, defaultTextFamilyId: c.id };
      break;
    case 'upsertSpotFamily':
      p.settings = writeSpotFamily(p.settings, { ...c.family, name: c.family.name.trim() });
      break;
    case 'removeSpotFamily':
      p.settings = removeSpotFamilyFrom(p.settings, c.id);
      break;
    case 'setDefaultSpotFamily':
      p.settings = c.kind === 'elevation'
        ? { ...p.settings, defaultSpotElevationFamilyId: c.id }
        : { ...p.settings, defaultSpotCoordinateFamilyId: c.id };
      break;
    case 'upsertRevisionCloudFamily':
      p.settings = writeRevisionCloudFamily(p.settings, { ...c.family, name: c.family.name.trim() });
      break;
    case 'removeRevisionCloudFamily':
      p.settings = removeRevisionCloudFamilyFrom(p.settings, c.id);
      break;
    case 'setDefaultRevisionCloudFamily':
      p.settings = { ...p.settings, defaultRevisionCloudFamilyId: c.id };
      break;
    case 'upsertNorthArrowFamily':
      p.settings = writeNorthArrowFamily(p.settings, { ...c.family, name: c.family.name.trim() });
      break;
    case 'removeNorthArrowFamily':
      p.settings = removeNorthArrowFamilyFrom(p.settings, c.id);
      break;
    case 'setDefaultNorthArrowFamily':
      p.settings = { ...p.settings, defaultNorthArrowFamilyId: c.id };
      break;
    case 'upsertTerrainTextFamily':
      p.settings = writeTerrainTextFamily(p.settings, { ...c.family, name: c.family.name.trim() });
      break;
    case 'removeTerrainTextFamily':
      p.settings = removeTerrainTextFamilyFrom(p.settings, c.id);
      break;
    case 'upsertLotFamily':
      p.settings = writeLotFamily(p.settings, { ...c.family, name: c.family.name.trim() });
      break;
    case 'removeLotFamily':
      p.settings = removeLotFamilyFrom(p.settings, c.id);
      break;
    case 'setMarks': {
      for (const a of c.assignments) {
        const e = p.elements[a.id];
        if (e && 'mark' in e) (e as { mark: string }).mark = a.mark;
      }
      break;
    }
    case 'setDxfLayerStyle': {
      const layer = c.layer.trim();
      if (layer) p.dxfLayers = { ...(p.dxfLayers ?? {}), [layer]: { ...c.style } };
      break;
    }
    case 'resetDxfLayers':
      delete p.dxfLayers;
      break;
    case 'toggleOpeningFavorite': toggleFavoriteIn(p, c.id); break;
    case 'addView':
    case 'updateView':
    case 'deleteView':
      applyViewCommand(p, c, lang);
      break;
    case 'batch':
      executarLoteVigas(p, () => {
        for (const sub of c.commands) applyCommand(p, sub, lang);
      });
      break;
    case 'setOpeningHost':
      setOpeningHost(p, c, lang);
      break;
    case 'setElementLevel': {
      const lajesNivel: Id[] = [];
      const vigasNivel: Id[] = [];
      for (const id of new Set(c.ids)) {
        const e = p.elements[id];
        if (!e) continue;
        if (!isSlab(e) && !isBeam(e)) continue;
        if (e.levelId === c.levelId) continue;
        if (isSlab(e)) lajesNivel.push(id);
        else vigasNivel.push(id);
      }
      for (const id of lajesNivel) {
        const e = p.elements[id];
        if (isSlab(e) && e.grupoLancamento !== undefined) marcarGrupoNoLoteAcompanhamento(e.grupoLancamento);
      }
      const vigasAntes = vigasNivel
        .map((id) => p.elements[id])
        .filter(isBeam)
        .map((b) => ({ ...b, a: { ...b.a }, b: { ...b.b } }));
      applyElementLevel(p, c, lang);
      for (const id of lajesNivel) {
        const s = p.elements[id];
        if (!isSlab(s)) continue;
        const next = sanitizarApoiosBordaLaje(p, s);
        if (next !== s) p.elements[id] = next;
      }
      if (vigasNivel.length > 0) {
        revalidarApoiosDasVigas(p, vigasNivel);
        const depois = vigasNivel.map((id) => p.elements[id]).filter(isBeam);
        acompanharVigasAlteradas(p, [...vigasAntes, ...depois]);
      }
      break;
    }
    default: {
      const tipo = (c as { type?: unknown }).type;
      throw new Error(`comando desconhecido: "${String(tipo).slice(0, 64)}"`);
    }
  }
}
