/* eslint-disable max-lines */
// Rótulo do passo de desfazer de cada comando (o texto que o Desfazer/Refazer mostra). Um rótulo por tipo de comando; o `never` do
// fim faz um comando novo sem rótulo não compilar.
import type { Command } from './commands.ts';
import { componentCommandLabel } from './componentCommands.ts';
import { circuitoCommandLabel } from './circuitosCommands.ts';
import { mep029CommandLabel } from './mep029Commands.ts';
import type { Lang } from './i18n.ts';
import { furnitureLabel, isFurnitureCommand } from './furniture/commands.ts';
import { isSobreposicaoCommand, sobreposicaoLabel } from './sobreposicaoCommands.ts';

export function labelOf(c: Command, lang: Lang = 'pt'): string {
  if (isFurnitureCommand(c)) return furnitureLabel(c, lang);
  if (isSobreposicaoCommand(c)) return sobreposicaoLabel(c, lang);
  switch (c.type) {
    case 'addWall':
      return 'Criar parede';
    case 'addCadDrawing':
      return 'Inserir CAD';
    case 'updateCadDrawing':
      return 'Editar CAD importado';
    case 'addGeneric':
      return 'Inserir objeto importado';
    case 'updateGeneric':
      return 'Editar objeto importado';
    case 'addCopyLink':
      return 'Manter cópias vinculadas';
    case 'deleteCopyLink':
      return 'Desvincular';
    case 'addFloor':
      return 'Criar piso';
    case 'upsertFloorType':
      return 'Editar tipo de piso';
    case 'deleteFloorType':
      return 'Excluir tipo de piso';
    case 'addSlab':
      return 'Criar laje';
    case 'upsertSlabType':
      return 'Editar tipo de laje';
    case 'deleteSlabType':
      return 'Excluir tipo de laje';
    case 'addRoof':
      return 'Criar telhado';
    case 'addCeiling':
      return 'Criar forro';
    case 'addCeilings':
      return c.ceilings.length === 1 ? 'Criar forro' : 'Criar forros por ambiente';
    case 'updateCeiling':
      return 'Alterar forro';
    case 'removeCeiling':
      return 'Excluir forro';
    case 'upsertCeilingType':
      return 'Editar tipo de forro';
    case 'deleteCeilingType':
      return 'Excluir tipo de forro';
    case 'duplicateCeilingType':
      return 'Duplicar tipo de forro';
    case 'addRoom':
      return 'Criar ambiente';
    case 'updateRoom':
      return 'Alterar ambiente';
    case 'removeRoom':
      return 'Excluir ambiente';
    case 'upsertRoofType':
      return 'Editar tipo de telhado';
    case 'deleteRoofType':
      return 'Excluir tipo de telhado';
    case 'addStair':
      return 'Criar escada';
    case 'upsertStairType':
      return 'Editar tipo de escada';
    case 'deleteStairType':
      return 'Excluir tipo de escada';
    case 'addRamp':
      return 'Criar rampa';
    case 'upsertRampType':
      return 'Editar tipo de rampa';
    case 'deleteRampType':
      return 'Excluir tipo de rampa';
    case 'addPool':
      return 'Criar piscina';
    case 'addPlanta':
      return 'Inserir planta';
    case 'updatePlanta':
      return 'Alterar planta';
    case 'deletePlanta':
      return 'Excluir planta';
    case 'addEspalhamento':
      return 'Espalhar plantas';
    case 'updateEspalhamento':
      return 'Alterar espalhamento de plantas';
    case 'deleteEspalhamento':
      return 'Excluir espalhamento de plantas';
    case 'addTrepadeira':
      return 'Criar trepadeira';
    case 'updateTrepadeira':
      return 'Alterar trepadeira';
    case 'deleteTrepadeira':
      return 'Excluir trepadeira';
    case 'setVento':
      return 'Alterar vento';
    case 'addBrise':
      return 'Criar brise';
    case 'updateBrise':
      return 'Alterar brise';
    case 'deleteBrise':
      return 'Excluir brise';
    case 'upsertTipoBrise':
      return 'Editar tipo de brise';
    case 'deleteTipoBrise':
      return 'Excluir tipo de brise';
    case 'updatePool':
      return 'Alterar piscina';
    case 'upsertPoolType':
      return 'Editar tipo de piscina';
    case 'deletePoolType':
      return 'Excluir tipo de piscina';
    case 'addOpening':
      return c.opening.kind === 'door' ? 'Inserir porta' : 'Inserir janela';
    case 'updateElements':
      return 'Alterar propriedades';
    case 'detachOutline':
      return 'Soltar contorno das paredes';
    case 'relinkOutline':
      return 'Revincular contorno às paredes';
    case 'detachCeilingRoom':
      return 'Soltar forro do ambiente';
    case 'relinkCeilingRoom':
      return 'Revincular forro ao ambiente';
    case 'setWallTilt':
      return c.ids.length === 1 ? 'Inclinar parede' : 'Inclinar paredes';
    case 'alignTiltOfChain':
      return 'Acompanhar inclinação da cadeia';
    case 'setOpeningPlane':
      return c.ids.length === 1 ? 'Mudar plano da abertura' : 'Mudar plano das aberturas';
    case 'setWallEnds':
      return 'Ajustar parede';
    case 'setJoin':
      return 'Alterar junção';
    case 'transform':
      return c.copy ? 'Copiar' : c.transform.kind === 'translate' ? 'Mover' : c.transform.kind === 'rotate' ? 'Rotacionar' : 'Espelhar';
    case 'splitWall':
      return 'Dividir parede';
    case 'splitSlabByBeams':
      return 'Dividir laje pelas vigas';
    case 'deleteElements':
      return 'Excluir';
    case 'upsertWallType':
      return 'Editar tipo de parede';
    case 'deleteWallType':
      return 'Excluir tipo de parede';
    case 'upsertMullionType':
      return 'Editar tipo de montante';
    case 'deleteMullionType':
      return 'Excluir tipo de montante';
    case 'upsertCurtainPanelType':
      return 'Editar tipo de painel';
    case 'deleteCurtainPanelType':
      return 'Excluir tipo de painel';
    case 'addGridLine':
      return 'Adicionar linha da grade';
    case 'moveGridLine':
      return 'Mover linha da grade';
    case 'lockGridLine':
      return c.locked ? 'Travar linha da grade' : 'Destravar linha da grade';
    case 'removeGridLine':
      return 'Apagar linha da grade';
    case 'removeSegment':
      return 'Remover segmento da grade';
    case 'restoreSegment':
      return 'Restaurar segmento da grade';
    case 'setLineMullion':
      return 'Trocar montante da linha';
    case 'clearLineOverride':
      return 'Voltar linha ao padrão';
    case 'setCellPanel':
      return 'Trocar painel da célula';
    case 'clearCellOverride':
      return 'Voltar célula ao padrão';
    case 'normalizarSobrescritas':
      return 'Normalizar sobrescritas da cortina';
    case 'setCellOpening':
      return 'Colocar esquadria na célula';
    case 'updateCellOpening':
      return 'Editar esquadria da célula';
    case 'removeCellOpening':
      return 'Remover esquadria da célula';
    case 'setCurtainHost':
      return 'Embutir cortina na parede';
    case 'clearCurtainHost':
      return 'Tirar cortina da parede hospedeira';
    case 'upsertMaterial':
      return 'Editar material';
    case 'upsertOpeningType':
      return 'Editar tipo de abertura';
    case 'deleteOpeningType': // SUPLEMENTOS:
      return 'Excluir tipo de abertura';
    case 'deleteMaterial': // SUPLEMENTOS:
      return 'Excluir material';
    case 'upsertLevel':
      return 'Editar nível';
    case 'deleteLevel':
      return 'Excluir nível';
    case 'setLevelViewRange':
      return 'Alterar intervalo de vista';
    case 'setProjectGraphics':
      return 'Alterar gráficos do projeto';
    case 'upsertLineStyle':
      return 'Editar estilo de linha';
    case 'removeLineStyle':
      return 'Excluir estilo de linha';
    case 'upsertFilledRegionType':
      return 'Editar tipo de região preenchida';
    case 'removeFilledRegionType':
      return 'Excluir tipo de região preenchida';
    case 'savePenSet':
      return 'Salvar conjunto de penas';
    case 'deletePenSet':
      return 'Excluir conjunto de penas';
    case 'setLevelGraphics':
      return 'Alterar gráficos da vista';
    case 'resetLevelGraphics':
      return 'Restaurar gráficos da vista';
    case 'setLevelDiscipline':
      return 'Alterar disciplina da planta';
    case 'setView3D':
      return 'Alterar a vista 3D';
    case 'resetView3D':
      return 'Restaurar a vista 3D';
    case 'setRender':
      return 'Alterar configurações de render';
    case 'resetRender':
      return 'Restaurar configurações de render';
    case 'setView3dDiscipline':
      return 'Alterar disciplina do 3D';
    case 'setViewHidden':
      return 'Ocultar na vista';
    case 'setSectionAnnotations':
      return 'Anotar no corte';
    case 'setSectionLevelExtent':
      return 'Criar/editar nível';
    case 'setSectionLevelHead':
      return 'Mover cabeça do nível';
    case 'setSectionGraphics':
      return 'Alterar gráficos do corte';
    case 'resetSectionGraphics':
      return 'Restaurar gráficos do corte';
    case 'setProjectName':
      return 'Renomear projeto';
    case 'setDefaults':
      return 'Padrões do projeto';
    case 'setSettings':
      return 'Configurações do projeto';
    case 'setEscalasDetalhamento':
      return 'Alterar escalas do detalhamento';
    case 'setEscalasDetalhamentoElemento':
      return 'Alterar escala do detalhamento';
    case 'setDimensionStyle':
      return 'Estilo de cotas';
    case 'upsertDimensionFamily':
      return 'Família de cotas';
    case 'removeDimensionFamily':
      return 'Excluir família de cotas';
    case 'setDefaultDimensionFamily':
      return 'Família de cotas padrão';
    case 'upsertTagFamily':
      return 'Família de etiqueta';
    case 'removeTagFamily':
      return 'Excluir família de etiqueta';
    case 'setDefaultTagFamily':
      return 'Família de etiqueta padrão';
    case 'upsertRoomLabelFamily':
      return 'Família de rótulo de ambiente';
    case 'removeRoomLabelFamily':
      return 'Excluir família de rótulo de ambiente';
    case 'setDefaultRoomLabelFamily':
      return 'Família de rótulo de ambiente padrão';
    case 'setMarks':
      return 'Numerar marcas';
    case 'setMarcasEstruturais':
      return 'Numerar marcas';
    case 'setMarcaEstrutural':
      return 'Editar marca estrutural';
    case 'trocarMarcasEstruturais':
      return 'Trocar marcas estruturais';
    case 'setElementArmadura':
      return 'Editar armadura do elemento';
    case 'setArmaduraPosicoes':
      return 'Renumerar posições da tabela de ferros';
    case 'setDxfLayerStyle':
      return 'Editar camada do DXF';
    case 'resetDxfLayers':
      return 'Restaurar camadas do DXF';
    case 'toggleOpeningFavorite':
      return 'Favoritar tipo de abertura';
    case 'addView':
      return 'Criar vista';
    case 'updateView':
      return 'Alterar vista';
    case 'deleteView':
      return 'Excluir vista';
    case 'batch':
      return 'Várias alterações';
    case 'setOpeningHost':
      return 'Trocar parede anfitriã';
    case 'setElementLevel':
      return 'Mudar de nível';
    case 'addDimension':
      return 'Criar cota';
    case 'updateDimension':
      return 'Editar cota';
    case 'removeDimension':
      return 'Excluir cota';
    case 'addRoomSeparator':
      return 'Criar linha de separação';
    case 'removeRoomSeparator':
      return 'Excluir linha de separação';
    case 'updateRoomSeparator':
      return 'Editar linha de separação';
    case 'addDetailLine':
      return 'Criar linha de detalhe';
    case 'updateDetailLine':
      return 'Editar linha de detalhe';
    case 'removeDetailLine':
      return 'Excluir linha de detalhe';
    case 'addDetailRegion':
      return 'Criar região de detalhe';
    case 'updateDetailRegion':
      return 'Editar região de detalhe';
    case 'removeDetailRegion':
      return 'Excluir região de detalhe';
    case 'addTag':
      return 'Criar etiqueta';
    case 'updateTag':
      return 'Editar etiqueta';
    case 'removeTag':
      return 'Excluir etiqueta';
    case 'addSpot':
      return 'Inserir cota de elevação/coordenada';
    case 'updateSpot':
      return 'Editar cota de elevação/coordenada';
    case 'removeSpot':
      return 'Excluir cota de elevação/coordenada';
    case 'addRevisionCloud':
      return 'Criar nuvem de revisão';
    case 'updateRevisionCloud':
      return 'Editar nuvem de revisão';
    case 'removeRevisionCloud':
      return 'Excluir nuvem de revisão';
    case 'addSymbol':
      return 'Inserir símbolo';
    case 'updateSymbol':
      return 'Editar símbolo';
    case 'removeSymbol':
      return 'Excluir símbolo';
    case 'addText':
      return 'Criar texto';
    case 'updateText':
      return 'Editar texto';
    case 'removeText':
      return 'Excluir texto';
    case 'addSheet':
      return 'Criar prancha';
    case 'updateSheet':
      return 'Editar prancha';
    case 'removeSheet':
      return 'Excluir prancha';
    case 'addViewport':
      return 'Adicionar vista à prancha';
    case 'updateViewport':
      return 'Mover vista da prancha';
    case 'removeViewport':
      return 'Excluir vista da prancha';
    case 'setSheetOrder':
      return 'Reordenar pranchas';
    case 'setStampFields':
      return 'Editar campos do carimbo';
    case 'setTitleData':
    case 'upsertStampTemplate':
      return 'Salvar modelo de carimbo';
    case 'removeStampTemplate':
      return 'Excluir modelo de carimbo';
    case 'upsertSheetTemplate':
      return 'Salvar modelo de prancha';
    case 'removeSheetTemplate':
      return 'Excluir modelo de prancha';
    case 'ensurePluginProjectUid':
      return 'Identificar projeto para plugins';
    case 'setPluginViewOverride':
      return 'Substituição de material de visualização';
    case 'clearPluginViewOverride':
      return 'Remover substituição de visualização';
    case 'setPluginData': // SUPLEMENTOS:
      return 'Gravar dados do plugin';
    case 'deletePluginData': // SUPLEMENTOS:
      return 'Remover dados do plugin';
    case 'setElementPluginData': // SUPLEMENTOS: dados do plugin por elemento
      return 'Gravar dados do plugin no elemento';
    case 'deleteElementPluginData': // SUPLEMENTOS: dados do plugin por elemento
      return 'Remover dados do plugin no elemento';
    case 'addView3DPoint':
      return 'Salvar ponto de vista 3D';
    case 'updateView3DPoint':
      return 'Editar ponto de vista 3D';
    case 'removeView3DPoint':
      return 'Excluir ponto de vista 3D';
    case 'setView3DPointOrder':
      return 'Reordenar pontos de vista 3D';
    case 'addGrid':
      return 'Criar grade';
    case 'updateGrid':
      return 'Editar grade';
    case 'removeGrid':
      return 'Excluir grade';
    case 'addGridType':
      return 'Criar tipo de grade';
    case 'updateGridType':
      return 'Editar tipo de grade';
    case 'removeGridType':
      return 'Excluir tipo de grade';
    case 'addAreaPlan':
      return 'Criar planta de área';
    case 'updateAreaPlan':
      return 'Alterar planta de área';
    case 'removeAreaPlan':
      return 'Excluir planta de área';
    case 'addPlanView':
      return 'Criar planta';
    case 'updatePlanView':
      return Object.keys(c.patch).every((k) => k === 'name') ? 'Renomear planta' : 'Alterar planta';
    case 'duplicatePlanView':
      return 'Duplicar planta';
    case 'removePlanView':
      return 'Excluir planta';
    case 'addView3d':
      return 'Criar vista 3D';
    case 'duplicateView3d':
      return 'Duplicar vista 3D';
    case 'updateView3d':
      return Object.keys(c.patch).every((k) => k === 'name') ? 'Renomear vista 3D' : 'Alterar vista 3D';
    case 'removeView3d':
      return 'Excluir vista 3D';
    case 'setPlanProjections':
      return 'Projeções';
    case 'setPlanGraphics':
      return 'Alterar gráficos da planta';
    case 'resetPlanGraphics':
      return 'Restaurar gráficos da planta';
    case 'setDisciplineProfile':
      return 'Alterar perfil da disciplina';
    case 'setCategoryDiscipline':
      return 'Remapear disciplina da categoria';
    case 'addProjectDiscipline':
      return 'Criar disciplina';
    case 'updateProjectDiscipline':
      return 'Editar disciplina';
    case 'removeProjectDiscipline':
      return 'Excluir disciplina';
    case 'addRoomTag':
      return 'Criar etiqueta de ambiente';
    case 'updateRoomTag':
      return 'Alterar etiqueta de ambiente';
    case 'removeRoomTag':
      return 'Excluir etiqueta de ambiente';
    case 'setRoomReference':
      return 'Mover referência do ambiente';
    case 'setRoomLabel':
      return 'Mover rótulo do ambiente';
    case 'upsertRoomCategory':
      return 'Editar categoria de ambiente';
    case 'removeRoomCategory':
      return 'Excluir categoria de ambiente';
    case 'addGuardaCorpo':
      return 'Adicionar guarda-corpo';
    case 'updateGuardaCorpo':
      return 'Editar guarda-corpo';
    case 'deleteGuardaCorpo':
      return 'Excluir guarda-corpo';
    case 'upsertTipoGuardaCorpo':
      return 'Editar tipo de guarda-corpo';
    case 'deleteTipoGuardaCorpo':
      return 'Excluir tipo de guarda-corpo';
    case 'upsertPerfilNorma':
      return 'Editar perfil de norma';
    case 'deletePerfilNorma':
      return 'Excluir perfil de norma';
    case 'setNormaGuardaCorpo':
      return 'Escolher norma do projeto';
    case 'addTerrain':
      return 'Adicionar terreno';
    case 'updateTerrain':
      return 'Editar terreno';
    case 'upsertTerrainType':
      return 'Editar tipo de terreno';
    case 'removeTerrainType':
      return 'Excluir tipo de terreno';
    case 'editTerrainFontes':
      return 'Editar pontos e curvas do terreno';
    case 'addTerrainRegion':
      return 'Adicionar região de terreno';
    case 'updateTerrainRegion':
      return 'Editar região de terreno';
    case 'setTerrainRegionContorno':
      return 'Editar contorno da região de terreno';
    case 'addLot':
      return 'Adicionar lote';
    case 'updateLot':
      return 'Editar lote';
    case 'setLotContorno':
      return 'Editar contorno do lote';
    case 'setLocalizacao':
      return 'Definir localização do projeto';
    case 'addMass':
      return 'Adicionar massa';
    case 'updateMass':
      return 'Editar massa';
    case 'setMassSecoes':
      return 'Editar seções da massa';
    case 'setMassArranjo':
      return 'Editar arranjo da massa';
    case 'upsertColorScheme':
      return 'Editar esquema de cores';
    case 'removeColorScheme':
      return 'Excluir esquema de cores';
    case 'addColumn':
      return 'Criar pilar';
    case 'upsertColumnType':
      return 'Editar tipo de pilar';
    case 'deleteColumnType':
      return 'Excluir tipo de pilar';
    case 'addBeam':
      return 'Criar viga';
    case 'upsertBeamType':
      return 'Editar tipo de viga';
    case 'deleteBeamType':
      return 'Excluir tipo de viga';
    case 'addFooting':
      return 'Criar sapata';
    case 'addPile':
      return 'Criar estaca';
    case 'upsertFootingType':
      return 'Editar tipo de sapata';
    case 'deleteFootingType':
      return 'Excluir tipo de sapata';
    case 'upsertPileType':
      return 'Editar tipo de estaca';
    case 'deletePileType':
      return 'Excluir tipo de estaca';
    case 'upsertTextFamily':
      return 'Editar família de texto';
    case 'removeTextFamily':
      return 'Excluir família de texto';
    case 'setDefaultTextFamily':
      return 'Definir família de texto padrão';
    case 'upsertSpotFamily':
      return 'Editar família de cota de ponto';
    case 'removeSpotFamily':
      return 'Excluir família de cota de ponto';
    case 'setDefaultSpotFamily':
      return 'Definir família de cota de ponto padrão';
    case 'upsertTerrainTextFamily':
      return 'Editar família de texto do terreno';
    case 'removeTerrainTextFamily':
      return 'Excluir família de texto do terreno';
    case 'upsertLotFamily':
      return 'Editar família de lote';
    case 'removeLotFamily':
      return 'Excluir família de lote';
    case 'upsertRevisionCloudFamily':
      return 'Editar família de nuvem de revisão';
    case 'removeRevisionCloudFamily':
      return 'Excluir família de nuvem de revisão';
    case 'setDefaultRevisionCloudFamily':
      return 'Definir família de nuvem padrão';
    case 'upsertNorthArrowFamily':
      return 'Editar família de seta norte';
    case 'removeNorthArrowFamily':
      return 'Excluir família de seta norte';
    case 'setDefaultNorthArrowFamily':
      return 'Definir família de seta norte padrão';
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
      return componentCommandLabel(c);
    case 'addCircuitoEletrico':
    case 'renameCircuitoEletrico':
    case 'updateCircuitoEletrico':
    case 'removeCircuitoEletrico':
    case 'assignPontoCircuito':
    case 'removePontoCircuito':
    case 'moveCircuitoEletrico':
    case 'renameQuadroEletrico':
    case 'setUsoQuadroEletrico':
      return circuitoCommandLabel(c);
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
      return mep029CommandLabel(c);
    case 'setFacePaint':
      return 'Pintar face';
    case 'removeFacePaint':
      return 'Remover pintura da face';
    case 'setConjuntosSimbolos':
      return 'Alterar conjuntos de símbolos';
    default: {
      const _nunca: never = c;
      return _nunca;
    }
  }
}
