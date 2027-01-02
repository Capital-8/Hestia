export * from './types.ts';
export * from './infer.ts';
export * from './snapCad.ts';
export * from './numeric.ts';
export { perpendicularNeighbors, type PerpendicularWall } from './openingPlacement.ts';
export * from './openingGrips.ts';
export * from './pick.ts';
export * from './edit.ts';
export * from './alignFeatures.ts';
export * from './alignSolve.ts';
export * from './alignApply.ts';
export { AlignTool } from './alignTool.ts';
export * from './registry.ts';
export * from './pluginTool.ts'; // SUPLEMENTOS (fase H)
export * from './guardaCorpoTool.ts';
export * from './briseTool.ts';
export * from './brisePick.ts';
export * from './guardaCorpoGrips.ts';
export { MassTool } from './massTool.ts';
export { ALTURA_PADRAO, LADOS_MAX, LADOS_MIN, LADOS_PADRAO, MODOS_MASSA, PERFIS_MASSA, type ModoMassa, type PerfilTipo } from './massToolOpcoes.ts';
export * from './railingPick.ts';
export * from './terrainPick.ts';
export * from './terrainTool.ts';
export * from './terrainToolCurva.ts';
export * from './terrainHandles.ts';
export * from './terrainEditPick.ts';
export * from './terrainEditGestos.ts';
export * from './terrainItensPick.ts';
export * from './terrainEditTool.ts';
export * from './terrainEditPonto.ts';
export * from './terrainFormaGeom.ts';
export * from './terrainFormaCurva.ts';
export * from './terrainLabelTool.ts';
export * from './terrainRegionTool.ts';
export * from './terrainRegionHandles.ts';
export * from './terrainRegionPick.ts';
export * from './lotTool.ts';
export * from './lotHandles.ts';
export * from './lotPick.ts';
export { ToolBase } from './base.ts';
export { LevelTool, nextLevelName, LEVEL_Z_TOLERANCE, LEVEL_MIN_EXTENT } from './levelTool.ts';
export * from './wallGeom.ts';
export { WallTool } from './wallTool.ts';
export { effectiveWallBaseLevel, effectiveWallTop, resetWallPlacementOptions, type EffectiveWallTop } from './wallPlacement.ts';
export * from './clipboard.ts';
export * from './pasteTool.ts';
export * from './furnitureTool.ts';
export * from './tuboTool.ts';
export * from './dutoTool.ts';
export * from './eletrodutoTool.ts';
export { BandejaTool, CONFIG_BANDEJA, FAMILIA_BANDEJA, opcoesBandeja } from './bandejaTool.ts';
export * from './ligarRota.ts';
export * from './ligarTodas.ts';
export { LigarTool } from './ligarTool.ts';
export { DOMINIOS_DE_TUBO, familiaDeTuboParaDominio, origemDaLigacao, origemDoComponente, type OrigemDoTraco, type SemOrigem } from './tuboOrigem.ts';
export { alcaDeLigacao, ligacoesLivresDoSelecionado, registrarAlcasDeLigacao } from './ligacaoAlcas.ts';
export {
  ehFamiliaDeTrechoDeTubo, ehFamiliaDeTubo, ligacoesAbertas, ligacoesAbertasDoDominio, dominioDaPorta, ligacaoProxima,
  pontasDoTubo, semOrigem, regrasDoDominio, podeEncaixeDnNaPorta, type ContextoTraco, type LigacaoAberta,
} from './tuboApoio.ts';
export { extremosDoTubo, type PontoTubo } from './tuboGeometria.ts';
export * from './tuboEixo3dGuias.ts';
export * from './tuboVertical3d.ts';
export type { ModoCota } from './tuboPrumada.ts';
export * from './trocaBitolaAplicar.ts';
export * from './trocaPecaAplicar.ts';
export * from './pecaLinhaPlano.ts';
export { PecaLinhaTool } from './pecaLinhaTool.ts';
export { corrigirAviso, corrigirTudoSeguro, type AmbienteCorrecao, type ResultadoCorrecaoAplicada, type ResumoCorrigirTudo } from './corrigirRede.ts';
export * from './tuboComprimento.ts';
export { replanejarBarras, renormalizar, type ResultadoReplanejar } from './tuboReplanejar.ts';
export { sequenciaDe, expandirSequencias, type Sequencia } from './tuboSequencia.ts';
export * from './mepConjunto.ts';
export * from './tuboParalelo.ts';
export * from './furnitureFootprint.ts';
export * from './pasteLevels/types.ts';
export * from './pasteLevels/command.ts';
export * from './lengthEdit.ts';
export * from './hostedLoss.ts';
export * from './hospedagemInsercao.ts';
export * from './encaixeSoquete.ts';
export * from './hostedGuard.ts';
export * from './selectionFilters.ts';
export { registrarAlcasDeElemento, type GripHold, type GripProvider } from './selectGrips.ts';
export {
  insertSectionMarkVertex,
  removeSectionMarkVertex,
  sectionMarkGripAt,
  sectionMarkHandlePreview,
  sectionMarkHold,
  sectionMarkLineAt,
  type SectionMarkGrip,
  type SectionMarkMenuTarget,
} from './sectionMarkGrips.ts';
export { encaixeNaGradeDaParede } from './curtainGridLineTool.ts';
export * from './enclosed.ts';
export * from './roomPick.ts';
export * from './floorPick.ts';
export * from './openingSnapPoints.ts';
export * from './componentSnap.ts';
export { FloorTool } from './floorTool.ts';
export * from './roomCreate.ts';
export * from './ceilingRoom.ts';
export { RoomTool, ROOM_PROBLEM_TEXT } from './roomTool.ts';
export * from './slabPick.ts';
export * from './slabSlope.ts';
export * from './slabTool.ts';
export { SlopeTool } from './slabSlopeTool.ts';
export * from './roofGeom.ts';
export * from './roofPick.ts';
export { RoofTool } from './roofTool.ts';
export * from './roofEdges.ts';
export * from './roofCheck.ts';
export * from './roofFreeConvert.ts';
export * from './annotationPick.ts';
export * from './northArrowRotate.ts';
export { DimensionTool } from './dimensionTool.ts';
export { TextTool, TEXT_DEFAULT_HEIGHT_MM } from './textTool.ts';
export { RoofArrowTool } from './roofArrowTool.ts';
export * from './attachRoofTool.ts';
export * from './stairSketchState.ts';
export * from './stairRunEdit.ts';
export * from './stairStroke.ts';
export * from './stairPick.ts';
export * from './componentEdge.ts';
export * from './componentOps.ts';
export * from './componentGhost.ts';
export * from './componentGroupActions.ts';
export { ComponentTool, definirAplicadorDeKit, type AplicadorDeKit } from './componentTool.ts';
// `offsetEdge` do componente colide com o de roofEdges; no barrel ele sai como `offsetEdgeCommand`.
export {
  commitComponentEdge,
  moveEdge,
  offsetEdge as offsetEdgeCommand,
  splitEdge,
  trimEdge,
  alignEdge,
  type ComponentEditResult,
} from './componentEdit.ts';
export * from './stairCommands.ts';
export { StairTool, isStairTool, type StairStatus } from './stairTool.ts';
export * from './stairRunPlan.ts';
export * from './stairLiveMessages.ts';
export * from './stairLiveSession.ts';
export * from './rampOptions.ts';
export * from './rampCommands.ts';
export * from './rampPick.ts';
export * from './rampPreview.ts';
export * from './rampLiveMessages.ts';
export * from './rampLiveSession.ts';
export { RampTool } from './rampTool.ts';
export { PoolContourTool, PoolTool } from './poolTool.ts';
export { rampGripAt, rampHandlePreview, rampHold, type RampGrip } from './rampGrips.ts';
export { StairRunTool } from './stairRunTool.ts';
export { applyStairGrip, arcApex, stairGripAt, stairHandlePreview, stairHold, type StairChainKey, type StairGrip } from './stairGrips.ts';
export { stairFreeGripAt, stairFreeHandlePreview, stairFreeHold, type StairFreeGrip } from './stairFreeGrips.ts';
export * from './stairRunTypes.ts';
export {
  discardSpiralOnEdit,
  planSpiralRun,
  regenSpiralComponents,
  SPIRAL_DEFAULT_INNER,
  SPIRAL_MIN_SWEEP,
  spiralInfo,
  spiralOfStair,
  type SpiralInfo,
  type SpiralPlan,
  type SpiralPlanInput,
  type StairComponent,
} from './stairSpiralRun.ts';
export { spiralGripAt, spiralHandles, spiralHandlePoints, spiralHold, type SpiralGrip, type SpiralHandle } from './stairSpiralGrips.ts';
export * from './shortcutDefaults.ts';
export * from './perimeterSession.ts';
export * from './sketchShapes.ts';
export * from './sketchPickFace.ts';
export * from './sketchByPerimeter.ts';
export * from './perimeterModify.ts';
export * from './perimeterTool.ts';
export * from './perimeterCommit.ts';
export * from './perimeterModifyKind.ts';
export * from './dims/index.ts';
export { sectionInferContext, type SectionInferOptions } from './sectionContext.ts';
export { sectionSnapIndex, type SectionSnapIndex } from './sectionSnapIndex.ts';
export { sectionSnapIndexDoProjeto } from './sectionSnapComGuardaCorpo.ts';
export * from './mapeamentoCorte.ts';
export * from './sectionHeightGrips.ts';
export * from './openingToolCorte.ts';
export * from './beamToolCorte.ts';
export { resolveSectionAnnotations, resolveSectionDimensions, resolveSectionDimRef, sectionDimRefAt } from './sectionDimRefs.ts';
export * from './planoVista.ts';
export {
  pontoDoTresD,
  intersectarPlanoHorizontal,
  resolvePontoTubo3d,
  pontoDigitado3d,
  alvoLigar3d,
  segmentosVerificacao3d,
  type Raio3D,
  type SuperficieHit3D,
  type ModoPonto3D,
  type ResultadoPonto3D,
  type OpcoesTraco3D,
} from './planoTresD.ts';
export * from './traco3d.ts';
export * from './snapMalha3d.ts';
export * from './quadroZ.ts';
export * from './modosFerramenta.ts';
export * from './planoTrabalho3d.ts';
export * from './planoLivre3d.ts';
export * from './calculadorPosicao3d.ts';
export * from './servicoSnap3d.ts';
export * from './cotasTemporarias3d.ts';
export * from './cotasEsquadria3d.ts';
export * from './snapPlano3d.ts';
export * from './contorno3d.ts';
export * from './contornoTool3d.ts';
export * from './roomSeparatorTool3d.ts';
export * from './abertura3d.ts';
export * from './aberturaTool3d.ts';
export * from './columnTool.ts';
export * from './beamTool.ts';
export * from './footingTool.ts';
export * from './structuralPresets.ts';
export * from './wallShapes.ts';
export * from './ligarQuadro.ts';
export * from './ligarRotaCaminho.ts';
export * from './dimensionamentoHidraulicoAplicar.ts';
export * from './vegetacaoTool.ts';
export * from './vegetacaoPrevia3d.ts';
export * from './trepadeiraTool.ts';
export * from './saidasDaPeca.ts';
export * from './ligarQueda.ts';
export { embutidasPrimeiro } from './ligarCaixaLuminaria.ts';
export { t as textoDaFerramenta } from './i18n.ts';
export { aplicarPlanoTrecho } from './tuboPegadoresPlano.ts';
export * from './ancoras.ts';
export * from './caixaDaMalha.ts';
export * from './caixaAncoras.ts';
export * from './ancorasParede.ts';
export * from './ancoragemGesto.ts';
export { MoveTool, RotateTool } from './transformTools.ts';
export { SelectTool } from './selectTool.ts';
export * from './medidasVizinhos.ts';
