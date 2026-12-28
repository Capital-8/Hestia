export * from './viewport.ts';
export * from './gpu.ts';
export * from './vegetacao/index.ts';
// Textos do pacote (prefixo `rn_`): o idioma chega por parâmetro `lang` nas entradas públicas.
export * from './i18n.ts';
// Instrumentação de desempenho (Fase 0.2): contadores, instância do app e interceções de contexto.
export * from './perf/index.ts';
export * from './plan/types.ts';
export { contornoDaPreviaEmPlanta } from './plan/planComponents.ts';
export * from './plan/build.ts';
export { extensaoDoModelo, extensaoDaObra, ehDaObra, pontosDaExtensao, KINDS_NA_EXTENSAO, type CaixaPlano } from './plan/extensaoDoModelo.ts';
export * from './plan/zoomOps.ts';
export * from './plan/grid.ts';
export * from './plan/origemEixos.ts';
export * from './plan/cpuPlan.ts';
export * from './plan/gpuPlan.ts';
export * from './model3d/solids.ts';
export { furnitureViewBudget, AVISO_TRIANGULOS_MOVEIS, type OrcamentoDeMoveis, type OpcoesOrcamento } from './model3d/furnitureBudget.ts';
export { moveisIdDaInstancia, type OpcoesMoveis } from './model3d/furnitureSolids.ts';
export * from './model3d/facePaintSolids.ts';
export * from './model3d/facePaintExtrusions.ts';
export * from './model3d/facePick3d.ts';
export * from './model3d/faceHighlight.ts';
export * from './model3d/orbit.ts';
export { FOLGA_DO_ZOOM, passoDoZoom } from './model3d/passoDoZoom.ts';
export * from './model3d/pivoOrbita.ts';
export * from './model3d/scene3d.ts';
export * from './model3d/armaduraOverlay.ts';
// Projeção 2D pura das armaduras (cortes/elevações, docs/plugins/22-armaduras-cortes.md). Os símbolos de paleta/papel
// que já existem no overlay 3D (`PAPEIS_ARMADURA`, `CORES_PAPEL_ARMADURA`, `corDoPapelArmadura`) ficam os do 3D para
// não colidir; o restante da API 2D entra pelo nome próprio.
export {
  EPS_PROJECAO_ARMADURA,
  MAX_BARRAS_PROJECAO_ARMADURA,
  CORES_PAPEL_ARMADURA_DETALHAMENTO,
  COR_ARMADURA_MONOCROMATICA,
  corDoPapelDetalhamento,
  corDaPrimitivaDetalhamento,
  type OpcoesCorDetalhamento,
  corDaPrimitivaArmadura,
  validarPlanoDeVista,
  quadroDaVista,
  projetarPontoNoPlano,
  projetarComQuadro,
  pontoNaCaixa,
  recortarSegmentoNaCaixa,
  planoDaLinhaDeCorte,
  planoDaSecaoView,
  planosDaSecaoView,
  coletarBarrasEstruturais,
  projetarBarrasArmadura,
  projetarArmaduras,
  projetarArmadurasDeElementos,
  projetarArmadurasDaVista,
  recortarPrimitivas,
  primitivaNoPonto,
  resumoVazio,
  type MapaCoresPapelArmadura,
  type CaixaVista,
  type ModoVista,
  type PontoVista,
  type EstadoPrimitiva,
  type MotivoPrimitiva,
  type PrimitivaArmaduraBase,
  type PrimitivaDot,
  type PrimitivaLinha,
  type PrimitivaArmadura,
  type TipoElementoArmadura,
  type BarraComElemento,
  type OpcoesColetaArmaduras,
  type ColetaArmaduras,
  type OpcoesProjecaoArmadura,
  type ResumoPapelArmadura as ResumoPapelArmaduraProjecao,
  type ResumoProjecaoArmaduras,
  type ResultadoProjecaoArmaduras,
  type OpcoesPickingArmadura,
  type PlanoDeVista,
  type QuadroDeVista,
  type PontoProjetado,
  type OpcoesPlanoDaVista,
  type OpcoesProjecaoDaVista,
  projetarArmadurasPlanta,
  estatisticasProjecaoPlantaArmadura,
  zerarEstatisticasProjecaoPlantaArmadura,
  estatisticasGeracaoArmadura,
  zerarEstatisticasGeracaoArmadura,
  armaduraDoElementoCache,
  projetarSecaoHorizontalPilar,
  caixaDaSecaoHorizontalPilar,
  ESCALA_SECAO_PILAR,
  estatisticasSecaoPilar,
  zerarEstatisticasSecaoPilar,
  type PontoPlantaArmadura,
  type PrimitivaPlantaBase,
  type PrimitivaPlantaLinha,
  type PrimitivaPlantaDot,
  type PrimitivaPlantaArmadura,
  type ChamadaPlantaArmadura,
  type OpcoesProjecaoArmadurasPlanta,
  type ResultadoProjecaoArmadurasPlanta,
  type EstatisticasProjecaoPlantaArmadura,
  type EstatisticasGeracaoArmadura,
  type OpcoesSecaoHorizontalPilar,
  type ResultadoSecaoHorizontalPilar,
  type CotaSecaoPilar,
} from './armaduras/index.ts';
export {
  FONTE_CHAMADA_ARMADURA_MM,
  FONTE_COTA_FORMA_MM,
  MAX_FORMA_MM,
  RESERVA_FORMA_MM,
  RESERVA_FORMA_ALTURA_MM,
  ancoraDaChamadaArmadura,
  limparCacheAncorasChamadas,
  opsDaFormaDesdobrada,
  liderDaChamadaOps,
  type ContextoAncoraChamada,
  type FormaDesenhadaOps,
} from './armaduras/chamadas.ts';
export * from './plan/armadurasPlanta.ts';
export * from './armaduras/estiloDetalhamento.ts';
export * from './section/armaduras.ts';
export * from './model3d/texturas3d.ts';
// PNG determinístico (B3.4): texturas procedurais viram bytes sem depender do motor.
export { codificarPngRgba } from './model3d/pngDeterministico.ts';
// Pixels puros das texturas procedurais de acabamento (B3.5): o 3D e o render usam a MESMA geração.
export {
  ACABAMENTOS_PROCEDURAIS,
  TAMANHO_TEXTURA_ACABAMENTO,
  VERSAO_GERADOR_ACABAMENTO,
  gerarRgbaAcabamento,
  obterTexturasAcabamento,
  temAcabamentoProcedural,
  type RgbaAcabamento,
  type TexturasAcabamento,
} from './model3d/texturasMobiliario.ts';
export * from './model3d/pick3d.ts';
export * from './model3d/previaTresD.ts';
export * from './model3d/alcaVertical3d.ts';
export * from './model3d/pickLigacao3d.ts';
export * from './model3d/selecaoPorCaixa3d.ts';
export * from './model3d/previaComponente3d.ts';
export * from './model3d/previaVegetacao3d.ts';
export * from './model3d/cad3d.ts';
// Prévia do Colar alinhado: camada violeta translúcida, fora do picking e do realce.
export { CamadaFantasmas, COR_DO_FANTASMA, OPACIDADE_DO_FANTASMA, type OpcoesFantasmas } from './model3d/ghost.ts';
export * from './model3d/levels3d.ts';
export * from './model3d/levelsData.ts';
// Chaves de conteúdo por nível (ver `chaveNivel3d.ts`): a montagem 3D usa para saber o que precisa ser re-resolvido.
export { chavesDeNivel } from './model3d/chaveNivel3d.ts';
// Picking por ID buffer (R3): tabela de códigos, geometria do passe e o leitor da GPU (`PickGpu3d`).
export * from './model3d/pickIdBuffer3d.ts';
export * from './model3d/openingParts.ts';
// Aparência do vidro por tipo (`glassKind`): o 3D e a exportação do contrato de cena usam a mesma tabela.
export { APARENCIA_VIDRO, materialDoVidro, materialNoProjeto, type AparenciaVidro } from './model3d/glassAppearance.ts';
// Recursos de GPU da cena 3D (Fase 2.1/2.2): orçamento contábil, lotes por categoria/material e instâncias.
export { OrcamentoVram, TETO_VRAM_PADRAO } from './gpu/orcamento.ts';
export { GestorRecursosGpu, type OpcoesAtualizacao, type OpcoesGestor, type ResultadoGestor } from './gpu/gestorRecursos.ts';
export { caixaDePosicoes, LoteGeometriaGpu, mesclarLotes, unirCaixas, type Caixa, type DadosLote } from './gpu/loteGeometria.ts';
export { LoteLinhasGpu } from './gpu/loteLinhas.ts';
export { caixaDeMatrizes, InstanciasGpu } from './gpu/instanciasGpu.ts';
export * from './section/build.ts';
export * from './section/clip.ts';
export * from './section/frame.ts';
export * from './section/pick.ts';
export * from './section/handles.ts';
export * from './section/levelSelection.ts';
// Camada viva do corte/elevação: marcador de captura, guias/trilhas e tooltip de snap em (t,z), sem refazer a lista.
export * from './section/live.ts';
export { previewOverlay } from './plan/overlay.ts';
// Rótulos do corte/elevação resolvidos do papel (mm × escala) para pixels, como o `PlanFrame` faz na planta.
export * from './section/labels.ts';
export { sectionStyleOf, type SectionStyle } from './section/style.ts';
// Vista da planta (decisão 0013) e o que a exportação DXF reaproveita dela: a mesma geometria, o mesmo corte e a mesma pegada.
export { contextoDaVista } from './plan/viewContext.ts';
export { planViewVisivel } from './plan/planContext.ts';
export { apresentacoesDaDisciplinaNoDesenho, tonsDaDisciplinaNoDesenho, type TonsDaDisciplinaNoDesenho } from './plan/disciplinaNoDesenho.ts';
export { planViewOf, hiddenSelectionOps, limparCachePlanView, estatisticasPlanView, zerarEstatisticasPlanView, type PlanView } from './plan/view.ts';
export { limparVersoesPlanta } from './plan/versoesPlanta.ts';
export { liberarTexturasDeMoveis } from './model3d/furnitureTexturas.ts';
export { revisionCloudOps, spotAnnotationOps } from './plan/extraAnnotations.ts';
export { openingPlanWorldPaths, openingPlanDetail, openingDetailByZoom, type OpeningPlanWorldPath, type OpeningSymbolDetail, type OpeningSymbolOptions } from './plan/symbols.ts';
// Gráficos da vista (decisão 0015): estilo resolvido por nível, com o zoom corrente, e o padrão de uma categoria.
export { camadasDaRegiao, pecasPorPoligono, type PecaDeCamada } from './plan/camadasPena.ts';
export { defaultPaint, planStyleOf, type PlanPaint, type PlanStyle, type PlanVisual } from './plan/style.ts';
export { camadaDaSuperficie, corPadraoSuperficie, padraoSuperficieDaCamada, rotacaoDaTexturaCamada } from './plan/materialPlan.ts';
export { climbWalk, planFootprint, spiralByComponent, spiralPostRing, stairCut, type StairCut } from './plan/stairs.ts';
export { rampFootprint } from './plan/ramps.ts';
export { labelPoint } from './plan/floors.ts';
export { simboloPisoAntiderrapanteOps, COR_PISO_ANTIDERRAPANTE, RAIO_PISO_ANTIDERRAPANTE_MM, estatisticasSimboloPisoAntiderrapante, zerarEstatisticasSimboloPisoAntiderrapante, numeroLegendaPisoAntiderrapante } from './plan/pisoAntiderrapante.ts';
export { estatisticasChamadaPreventivaPlanta, zerarEstatisticasChamadaPreventivaPlanta } from './plan/planComponents.ts';
export { estatisticasBaloesDasChamadas, zerarEstatisticasBaloesDasChamadas } from './plan/planChamadasPreventivo.ts';
export { estatisticasTuboPlanta, zerarEstatisticasTuboPlanta, TRACEJADO_ELETRODUTO_PISO } from './plan/planTubo.ts';
export { estatisticasConexoesPlanta, zerarEstatisticasConexoesPlanta } from '@hestia/engine';
export { estatisticasLetrasComando, etiquetasDeComando, letrasDeComando, zerarEstatisticasLetrasComando } from './plan/planComandos.ts';
export { risersInClimbOrder } from './stairRisers.ts';
export { roofFootprint } from './plan/roofs.ts';
export { poolOps, poolSelectionOps, poolPlanArea, centroid as poolCentroid } from './plan/pools.ts';
export { openingTagLabels } from './plan/openingTags.ts';
// Pranchas (decisão 0022): lista de desenho da folha em mm de papel, para a tela e o PDF.
export * from './sheet/types.ts';
export { hatchPartsOf, HATCH_PITCH_MM, HATCH_MIN_PX, periodoHachuraPx, hachuraSimplificada, coberturaMediaHachura, type HatchPartsOptions } from './sheet/hatch.ts';
export { hatchSegments, HATCH_MIN_PITCH_PX, HATCH_MIN_PITCH_MM, estatisticasSegmentosHachura, zerarEstatisticasSegmentosHachura, type HatchSegment } from './plan/hatch.ts';
export * from './sheet/build.ts';
export { areaPlanPartsOf, areaTableLevelsSizeMm, areaTablePartsOf, planPartsOf, removedViewParts, sectionPartsOf } from './sheet/viewports.ts';
export { tabelaDimensionamentoHidraulicoPartsOf } from './sheet/dimensionamentoHidraulico.ts';
export { unifilarPartsOf, tamanhoDoUnifilarMm } from './sheet/unifilar.ts';
export { esquemaQuadroPartsOf, tamanhoDoEsquemaDoQuadro } from './sheet/esquemaQuadro.ts';
export { LABEL_MM, SHEET_PX_PER_MM, partsOf, toPaper, viewMappingOf } from './sheet/convert.ts';
export { defaultViewportModelPoint, viewportModelPoint, viewportModelPointOfView } from './sheet/anchor.ts';
export { assinaturaDoKernelDoDesenho } from './kernelPronto.ts';
export { sheetCacheStats, computeSectionCached, viewportPartsKey, temViewportPartsCached, semearSectionCache, semearViewportParts, estimarBytesViewportParts } from './sheet/partsCache.ts';
export { chaveDoContexto, contextoDaFolha, ehFolhaPreventiva, planDaFolha, type ContextoDaFolha } from './sheet/contextoDaFolha.ts';
export * from './sheet/vista3d.ts';
export { guardarPartesVista3dCache } from './sheet/vista3dCache.ts';
export { CHAVE_PARTE_GLOBAL, ConstrutorVetoresPorParte, chavesPorParteVista3d, type ConjuntoPartesVetores } from './sheet/vista3dNiveis.ts';
export { MotorPartesVista3d } from './sheet/vista3dIncremental.ts';
export { familyDetailContentMm, type FamilyDetailSource } from './sheet/familyDetail.ts';
export { desenhoDoDetalhe, detalhePreventivoContentMm, detalhePreventivoPartsOf, escalaDoDetalhePreventivo, type DetalhePreventivoSource } from './sheet/preventivo/detalhes.ts';
export { planoEmergenciaPartsOf, planoEmergenciaContentMm, LEGENDA_LARGURA as PLANO_EMERGENCIA_LEGENDA_MM } from './sheet/preventivo/planoEmergencia.ts';
export { tp as textoPreventivo, nomeDoDetalhePreventivo, rotuloDoParametroPreventivo, type ChaveTextoPreventivo } from './sheet/preventivo/textos.ts';
export { legendaPreventivoSizeMm } from './sheet/preventivo/legendaPreventivo.ts';
export { caixaDasChamadasDaPlanta, idsOcultosNaPlanta, idsVisiveisNaPlanta, type CaixaChamadas } from './sheet/chamadasPlantaBox.ts';
export { legendaSoDePlacas, mepSheetPartsOf, mepSheetSizeMm, mepSheetTemLinhas, type TabelaMep, type TamanhoTabelaMep } from './sheet/mepTables.ts';
export { scheduleTableContent, scheduleTablePartsOf, scheduleTableSizeMm } from './sheet/scheduleTables.ts';
export { paginarTabelaComGrupos, paginarTabelaLinhas, TABELA_BLOCO_ESPACO_MM, type BlocoTabelaPaginado, type OpcoesPaginacaoTabela, type PaginaTabelaPaginada, type PaginacaoTabela } from './sheet/tabelaPaginacao.ts';
export { armaduraDetailContentMm, armaduraDetailPartsOf, nomeDaParteDetalheArmadura, nomeDoElementoDetalheArmadura } from './sheet/armaduraDetail.ts';
export { sheetListPartsOf, sheetListSizeMm, sheetListContent } from './sheet/sheetList.ts';
export { paperTablePartsOf, paperTableHeightMm, type PaperTableContent, type PaperTableColumn, type PaperTableRow } from './sheet/paperTable.ts';
export { STAMP_H, STAMP_W, captionOf, stampHeightOf } from './sheet/frame.ts';
export { stampFieldLabel, stampPreviewParts } from './sheet/stamp.ts';
export { textUnits, fitCellText, layoutCell } from './sheet/stampGrid.ts';
export { dataUrlImageSize, fitImageBox, wrapFreeText } from './sheet/freeItems.ts';
// Ambientes (decisão 0018, 0037): nome e centro de cada ambiente, o mesmo texto da planta de piso e do DXF.
export { roomFullText, roomLabelAt, roomNameText, rotulosDosAmbientesNoNivel, roomOps, type RotuloAmbienteNoNivel } from './plan/rooms.ts';
export { caixaDasLinhasDoRotulo, caixaDasLinhasDoRotuloEmModelo, desvioVerticalGirado, girarPontoModelo, pontoNaCaixaDoRotulo, pontoNaCaixaGirada, retanguloGirado, type LinhaCaixaRotulo, type RetanguloRotulo } from './plan/labelGeometry.ts';
export { areaPlanLegendOps, areaPlanRoomOps, areaPlanTableOps, areaPlanTagOps, labelGhostOps, referenceAt, referenceSegments, roomTagLines, tagBoxModel } from './plan/areaPlan.ts';
export * from './plan/sketch.ts';
// Anotações (textos e cotas): desenho, caixa do texto, moldura e destaque de seleção/hover.
export { annotationHighlightOps, annotationsOfLevel, blocoEm, drawnAnnotations, linhasDoTexto, noteOps, roomSeparatorStrokes, textBlockModel, type NoteLook, type NoteOps, type NoteTarget, type TextBlockModel } from './plan/notes.ts';
export * from './section/guardaCorpo.ts';
export * from './section/terreno.ts';
export * from './section/lote.ts';
export * from './model3d/lote3d.ts';
export * from './plan/terrenoEdicaoOverlay.ts';
export * from './familia/index.ts';
export * from './familia/usinagensMarcadores.ts';
export * from './model3d/componentSolids.ts';
export * from './model3d/gizmoComponenteTipos.ts';
// Sobreposições efêmeras de resultado por plugin (`view.overlay`, docs/plugins/11-plataforma.md).
export * from './model3d/pluginOverlay.ts';
export { GizmoComponente3D } from './model3d/gizmoComponente3d.ts';
export * from './plan/vegetacaoSimbolo.ts';
export { vegetacaoOps } from './plan/vegetacao.ts';
export { frenteDaVegetacao } from './plan/vegetacaoFrente.ts';
export { desenhosEmPlanta } from './plan/vegetacaoDesenhos.ts';
export { temDesenho } from './vegetacao/desenho2d/dados.ts';
export { oclusor } from './vegetacao/desenho2d/recorte.ts';
export * from './section/vegetacao.ts';
export { Vegetacao3d, assinaturaVegetacao } from './model3d/vegetacao3d.ts';
export { PisoAntiderrapante3d } from './model3d/pisoAntiderrapante3d.ts';
export * from './detalhamento/index.ts';
export * from './caixaCorte/cena.ts';
export * from './caixaCorte/corpos.ts';
export * from './caixaCorte/pick.ts';
export * from './caixaCorte/vetores.ts';
export * from './caixaCorte/prancha.ts';
