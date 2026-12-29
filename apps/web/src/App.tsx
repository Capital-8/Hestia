/* eslint-disable max-lines -- a raiz do app junta as camadas (integração com as paletas de móveis); extrair os atalhos depois. */
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { editor } from './editor/controller.ts';
import { transfer } from './editor/transfer.ts';
import { teclaOperaSeletor } from './editor/seletorNativo.ts';
import { useProjetoDerivado } from './editor/projetoDerivado.ts';
import { useUi } from './editor/state.ts';
import { chromeDoEditorVisivel, renderViewAtiva, teclaDaViewRender } from './editor/renderView.ts';
import { useI18n } from './editor/i18n.ts';
import { atalhoAtual } from './editor/shortcutConfig.ts';
import { guardarSessao, lerSessao, limparSessao, sessaoNoProjeto } from './editor/sessao.ts';
import { tabOf } from './editor/viewTabActions.ts';
import type { OpenView, PlanKind } from './editor/openViews.ts';
import { useCollabIntegration } from './collab/useCollabIntegration.ts';
import { parseCollabUrlParams } from './collab/tokens.ts';
import { CollabPresenceOverlay } from './ui/collab/CollabPresenceOverlay.tsx';
import { dockWidths } from './editor/dockLayout.ts';
import { Dock } from './ui/Dock.tsx';
import { FileMenu } from './ui/FileMenu.tsx';
import { IconDefs } from './ui/Icon.tsx';
import { IfcImportOverlay } from './ui/IfcImportOverlay.tsx';
import { RenderView } from './ui/render/RenderView.tsx';
import { aquecerSheetPartsWorker } from './ui/sheet/sheetPartsWorker.ts';
import { aquecerVista3dWorker } from './ui/sheet/vista3dCliente.ts';
import { VisualizadorTelaCheiaHost } from './ui/render/galeria/visualizador/index.ts';
import { fecharIntegracaoRenderViewSeExistir, agendarPreAquecimentoRender } from './render/integracao/sessaoView.ts';
import { HomeScreen } from './ui/home/HomeScreen.tsx';
import { TelaDeAbertura } from './ui/home/TelaDeAbertura.tsx';
import { useKernelPendente } from './editor/kernelPendente.ts';
import { EmptyViews } from './ui/EmptyViews.tsx';
import { OptionsBar } from './ui/OptionsBar.tsx';
import { Ribbon } from './ui/Ribbon.tsx';
import { StatusBar } from './ui/StatusBar.tsx';
import { PainelPreventivo } from './ui/preventivo/PainelPreventivo.tsx';
import { ProximoPassoBarra } from './ui/guia/ProximoPassoBarra.tsx';
import { TitleBar } from './ui/TitleBar.tsx';
import { FamilyEditor } from './ui/familia/FamilyEditor.tsx';
import { OrcamentoProjeto } from './ui/OrcamentoProjeto.tsx';
import { TabelaFerrosPainel } from './ui/tabelaFerros/TabelaFerrosPainel.tsx';
import { NegativaApoioJanela } from './ui/NegativaApoioJanela.tsx';
import { ResumoAcoPainel } from './ui/resumoAco/ResumoAcoPainel.tsx';
import { PaletaMoveis } from './ui/PaletaMoveis.tsx';
import { MontarFila } from './ui/MontarFila.tsx';
import { useFamilia } from './ui/familia/familiaStore.ts';
import { Tutorial } from './ui/Tutorial.tsx';
import { ViewControlBar } from './ui/ViewControlBar.tsx';
import { ViewTabs } from './ui/ViewTabs.tsx';
import { startPaneSync } from './editor/paneStore.ts';
import { PaneGrid } from './ui/PaneGrid.tsx';
import { useNarrow } from './ui/useNarrow.ts';
import { SheetDialog } from './ui/dialogs/SheetDialog.tsx';
import { StampEditorDialog } from './ui/dialogs/StampEditorDialog.tsx';
import { TitleDataDialog } from './ui/dialogs/TitleDataDialog.tsx';
import { SheetTemplatesDialog } from './ui/dialogs/SheetTemplatesDialog.tsx';
import { SheetLayoutDialog } from './ui/dialogs/SheetLayoutDialog.tsx';
import { AddViewDialog } from './ui/dialogs/AddViewDialog.tsx';
import { RenumberSheetsDialog } from './ui/dialogs/RenumberSheetsDialog.tsx';
import { WallTiltDialog } from './ui/dialogs/WallTiltDialog.tsx';
import { JanelaMontarQuadro } from './ui/quadroJanela/JanelaMontarQuadro.tsx';
import { RevisionDialog } from './ui/dialogs/RevisionDialog.tsx';
import { PublishDialog } from './ui/dialogs/PublishDialog.tsx';
import { AutoCotaDialog } from './ui/dialogs/AutoCotaDialog.tsx';
import { MaterialsDialog } from './ui/dialogs/MaterialsDialog.tsx';
import { LevelsDialog, OpeningTypeDialog, ShortcutsDialog, StartDialog } from './ui/dialogs/OtherDialogs.tsx';
import { UnitsDialog } from './ui/dialogs/UnitsDialog.tsx';
import { HostedLossDialog } from './ui/dialogs/HostedLossDialog.tsx';
import { ConfirmacaoDialog } from './ui/dialogs/ConfirmacaoDialog.tsx';
import { RoofStepDialog } from './ui/dialogs/RoofStepDialog.tsx';
import { AlertaDialog } from './ui/dialogs/AlertaDialog.tsx';
import { AreaMergeDialog } from './ui/dialogs/AreaMergeDialog.tsx';
import { DimensionSettingsDialog } from './ui/dialogs/DimensionSettingsDialog.tsx';
import { DimensionFamiliesDialog } from './ui/dialogs/DimensionFamiliesDialog.tsx';
import { ShortcutsConfigDialog } from './ui/dialogs/ShortcutsConfigDialog.tsx';
import { WallScheduleDialog } from './ui/dialogs/WallScheduleDialog.tsx';
import { FloorTypeDialog } from './ui/dialogs/FloorTypeDialog.tsx';
import { FloorScheduleDialog } from './ui/dialogs/FloorScheduleDialog.tsx';
import { RoomScheduleDialog } from './ui/dialogs/RoomScheduleDialog.tsx';
import { RoomCategoriesDialog } from './ui/dialogs/RoomCategoriesDialog.tsx';
import { SlabTypeDialog } from './ui/dialogs/SlabTypeDialog.tsx';
import { SlabScheduleDialog } from './ui/dialogs/SlabScheduleDialog.tsx';
import { CeilingScheduleDialog } from './ui/dialogs/CeilingScheduleDialog.tsx';
import { CeilingTypeDialog } from './ui/dialogs/CeilingTypeDialog.tsx';
import { RoofTypeDialog } from './ui/dialogs/RoofTypeDialog.tsx';
import { RoofScheduleDialog } from './ui/dialogs/RoofScheduleDialog.tsx';
import { VegetacaoScheduleDialog } from './ui/vegetacao/VegetacaoScheduleDialog.tsx';
import { WallTypeDialog } from './ui/dialogs/WallTypeDialog.tsx';
import { StairTypeDialog } from './ui/dialogs/StairTypeDialog.tsx';
import { StairScheduleDialog } from './ui/dialogs/StairScheduleDialog.tsx';
import { RampTypeDialog } from './ui/dialogs/RampTypeDialog.tsx';
import { MassSecoesDialog } from './ui/dialogs/MassSecoesDialog.tsx';
import { GuardaCorpoTypeDialog } from './ui/dialogs/guardaCorpoType/index.tsx';
import { NormaGuardaCorpoDialog } from './ui/dialogs/normaGuardaCorpo/index.tsx';
import { RampScheduleDialog } from './ui/dialogs/RampScheduleDialog.tsx';
import { GuardaCorpoScheduleDialog } from './ui/dialogs/GuardaCorpoScheduleDialog.tsx';
import { MassScheduleDialog } from './ui/dialogs/MassScheduleDialog.tsx';
import { MassPisosDialog } from './ui/dialogs/MassPisosDialog.tsx';
import { MassParedesDialog } from './ui/dialogs/MassParedesDialog.tsx';
import { OpeningScheduleDialog } from './ui/dialogs/OpeningScheduleDialog.tsx';
import { GraphicsVisibilityDialog } from './ui/dialogs/GraphicsVisibilityDialog.tsx';
import { ProjectionsDialog } from './ui/dialogs/ProjectionsDialog.tsx';
import { DisciplineConfigDialog } from './ui/dialogs/DisciplineConfigDialog.tsx';
import { PenasDialog } from './ui/dialogs/penas/PenasDialog.tsx';
import { FilledRegionTypesDialog } from './ui/dialogs/FilledRegionTypesDialog.tsx';
import { DxfExportDialog } from './ui/dialogs/DxfExportDialog.tsx';
import { ImportCadDialog } from './ui/dialogs/ImportCadDialog.tsx';
import { ImportTerrenoDialog } from './ui/dialogs/ImportTerrenoDialog.tsx';
import { LocalizacaoDialog } from './ui/dialogs/LocalizacaoDialog.tsx';
import { BlenderRenderDialog } from './ui/dialogs/BlenderRenderDialog.tsx';
import { TerrenoScheduleDialog } from './ui/dialogs/TerrenoScheduleDialog.tsx';
import { LoteScheduleDialog } from './ui/dialogs/LoteScheduleDialog.tsx';
import { LoteRumosDialog } from './ui/dialogs/LoteRumosDialog.tsx';
import { ImportFurnitureDialog } from './ui/dialogs/ImportFurnitureDialog.tsx';
import { FamiliasImportadasDialog } from './ui/dialogs/FamiliasImportadasDialog.tsx';
import { ManageCadDialog } from './ui/dialogs/ManageCadDialog.tsx';
import { RedeDiagnosticoDialog } from './ui/dialogs/RedeDiagnosticoDialog.tsx';
import { CircuitosDialog } from './ui/dialogs/CircuitosDialog.tsx';
import { SistemasDialog } from './ui/dialogs/SistemasDialog.tsx';
import { GuiaDialog } from './ui/guia/GuiaPainel.tsx';
import { EtiquetasMepDialog } from './ui/dialogs/EtiquetasMepDialog.tsx';
import { QuantitativosEletricosDialog } from './ui/dialogs/QuantitativosEletricosDialog.tsx';
import { QuantitativosHidraulicosDialog } from './ui/dialogs/QuantitativosHidraulicosDialog.tsx';
import { QuadroDeCargasDialog } from './ui/dialogs/QuadroDeCargasDialog.tsx';
import { DiagramaUnifilarDialog } from './ui/circuitos/DiagramaUnifilarDialog.tsx';
import { NotasProjetoDialog } from './ui/dialogs/NotasProjetoDialog.tsx';
import { TabelasDimensionamentoDialog } from './ui/circuitos/TabelasDimensionamentoDialog.tsx';
import { PecasDoTipoDialog } from './ui/dialogs/PecasDoTipoDialog.tsx';
import { PaletaAparelhos } from './ui/ribbon/PaletaAparelhos.tsx';
import { ExperimentosDialog } from './ui/dialogs/ExperimentosDialog.tsx';
import { renderHabilitado } from './editor/recursos.ts';
import { OptionalComponentsDialog } from './ui/dialogs/OptionalComponentsDialog.tsx';
import { SobreDialog } from './ui/dialogs/SobreDialog.tsx';
import { pluginHost } from './plugins/appPorts.ts';
import { PluginBatchPreviewDialog } from './ui/dialogs/PluginBatchPreviewDialog.tsx';
import { ExternalToolsDialog } from './ui/dialogs/ExternalToolsDialog.tsx';
import { PluginDialog } from './plugins/pluginUi.tsx';
import { PluginPanels } from './ui/PluginPanel.tsx'; // SUPLEMENTOS (fase H)
import { PluginErrorToast } from './ui/PluginErrorToast.tsx';
import { PluginIoProgress } from './ui/PluginIoProgress.tsx';
import { RemoverSuplementoDialog } from './ui/dialogs/RemoverSuplementoDialog.tsx';
import { ChatPanel } from './ui/agent/ChatPanel.tsx';
import { ChatBoundary } from './ui/agent/ChatBoundary.tsx';
import { ChatRuntime } from './ui/agent/ChatRuntime.tsx';
import { PedidoExterno } from './ui/agent/PedidoExterno.tsx';
import { useChat } from './chat/store.ts';
import { larguraChatEfetiva } from './chat/layoutPainel.ts';
import { SupplementsDialog } from './ui/dialogs/SupplementsDialog.tsx';
import { isManagerShortcut } from './plugins/supShortcut.ts'; // SUPLEMENTOS: fase J
import { alternarPerf, isPerfShortcut } from './debug/perf/index.ts'; // WP-A0: diagnóstico 3D (Ctrl+Shift+P)
import { autoPrepararBenchOrbita } from './debug/perf/benchPreparo.ts'; // WP-A0: autopreparo do `?bench=orbit`
import { PluginResultDialog } from './ui/dialogs/PluginResultDialog.tsx';
import { PluginSchedule } from './ui/PluginSchedule.tsx';
import { startSupplements } from './plugins/supApp.ts';
import { registrarLigadorDeRedePadrao } from './ui/ribbon/registrarLigadorKit.ts';
import { AvisoAtualizacaoDialog } from './ui/dialogs/AvisoAtualizacaoDialog.tsx';
import { verificarAvisoAoAbrir } from './editor/atualizacao/auto.ts';
import { definirAtualizacaoPendente } from './editor/atualizacao/ponte.ts';
import { MoveLevelDialog } from './ui/MoveLevel.tsx';
import { LevelMoveConflictDialog } from './ui/LevelMoveConflictDialog.tsx';
import { GridTypeDialog } from './ui/dialogs/GridTypeDialog.tsx';
import { TextDialog, useCaixaDeTextoAberta } from './ui/dialogs/TextDialog.tsx';
import { SelectLevelsDialog } from './ui/dialogs/SelectLevelsDialog.tsx';
import { SalvarSemPastaDialog } from './ui/dialogs/SalvarSemPastaDialog.tsx';
import { DialogoExtra } from './ui/dialogs/DialogoExtra.tsx';
import { decodificarDialogoDeTipo } from './editor/dialogoDeTipo.ts';

/**
 * Host do diálogo "Selecionar níveis": lê o projeto e o buffer da área de transferência fora do switch de diálogos
 * (o switch não pode chamar hook) e liga os dois caminhos: prévia no 3D ou colar direto.
 */
function SelectLevelsHost(): ReactElement | null {
  const clip = transfer.clipBuffer();
  if (!clip) return null;
  const p = editor.project;
  return (
    <SelectLevelsDialog
      levels={p.levels.map((l) => ({ id: l.id, name: l.name, elevation: l.elevation }))}
      originLevelIds={transfer.originLevelIds(clip)}
      elementCount={transfer.elementCount(clip)}
      initialSelected={useUi.getState().pastePreview?.levelIds ?? []}
      initialLink={false}
      onCancel={() => editor.cancelPasteLevelsDialog()}
      onPreview={(levelIds, link) => {
        if (editor.previewPasteLevels(levelIds, link)) useUi.setState({ dialog: null });
      }}
      onPaste={(levelIds, link) => {
        if (editor.pasteLevelsDirect(levelIds, link)) useUi.setState({ dialog: null });
      }}
    />
  );
}

function Dialogs(): ReactElement | null {
  const d = useUi((s) => s.dialog);
  const arg = useUi((s) => s.dialogArg);
  switch (d) {
    case 'wallType': {
      const d = decodificarDialogoDeTipo(arg);
      return d.typeId ? <WallTypeDialog typeId={d.typeId} elementoId={d.elementoId} /> : null;
    }
    case 'floorType': {
      const d = decodificarDialogoDeTipo(arg);
      return d.typeId ? <FloorTypeDialog typeId={d.typeId} elementoId={d.elementoId} /> : null;
    }
    case 'montarQuadro':
      return arg ? <JanelaMontarQuadro quadroId={arg} onFechar={() => useUi.setState({ dialog: null, dialogArg: null })} /> : null;
    case 'floorSchedule':
      return <FloorScheduleDialog />;
    case 'roomSchedule':
      return <RoomScheduleDialog />;
    case 'roomCategories':
      return <RoomCategoriesDialog />;
    case 'slabType': {
      const d = decodificarDialogoDeTipo(arg);
      return d.typeId ? <SlabTypeDialog typeId={d.typeId} elementoId={d.elementoId} /> : null;
    }
    case 'slabSchedule':
      return <SlabScheduleDialog />;
    case 'ceilingType':
      return arg ? <CeilingTypeDialog typeId={arg} /> : null;
    case 'ceilingSchedule':
      return <CeilingScheduleDialog />;
    case 'roofType':
      return arg ? <RoofTypeDialog typeId={arg} /> : null;
    case 'roofSchedule':
      return <RoofScheduleDialog />;
    case 'vegetacaoSchedule':
      return <VegetacaoScheduleDialog />;
    case 'gridType':
      return arg ? <GridTypeDialog typeId={arg} /> : null;
    case 'stairType':
      return arg ? <StairTypeDialog {...decodificarDialogoDeTipo(arg)} /> : null;
    case 'stairSchedule':
      return <StairScheduleDialog />;
    case 'rampType':
      return arg ? <RampTypeDialog {...decodificarDialogoDeTipo(arg)} /> : null;
    case 'guardaCorpoType':
      return arg ? <GuardaCorpoTypeDialog typeId={arg} /> : null;
    case 'massSecoes':
      return arg ? <MassSecoesDialog massaId={arg} /> : null;
    case 'normaGuardaCorpo':
      return <NormaGuardaCorpoDialog />;
    case 'rampSchedule':
      return <RampScheduleDialog />;
    case 'guardaCorpoSchedule':
      return <GuardaCorpoScheduleDialog />;
    case 'massPisos':
      return <MassPisosDialog />;
    case 'massParedes':
      return <MassParedesDialog />;
    case 'massSchedule':
      return <MassScheduleDialog />;
    case 'openingSchedule':
      return <OpeningScheduleDialog />;
    case 'openingType':
      return arg ? <OpeningTypeDialog typeId={arg} /> : null;
    case 'materials':
      return <MaterialsDialog />;
    case 'levels':
      return <LevelsDialog />;
    case 'units':
      return <UnitsDialog />;
    case 'hostedLoss':
      return <HostedLossDialog />;
    case 'confirmacao':
      return <ConfirmacaoDialog />;
    case 'roofStep':
      return <RoofStepDialog />;
    case 'alerta':
      return <AlertaDialog />;
    case 'areaMerge':
      return <AreaMergeDialog />;
    case 'dimensions':
      return <DimensionSettingsDialog onApplyStyle={(patch) => editor.store.exec({ type: 'setDimensionStyle', patch }, 'Estilo de cotas')} />;
    case 'dimensionFamilies':
      return <DimensionFamiliesDialog />;
    case 'start':
      return <StartDialog />;
    case 'shortcuts':
      return <ShortcutsDialog />;
    case 'shortcutsConfig':
      return <ShortcutsConfigDialog />;
    case 'schedule':
      return <WallScheduleDialog />;
    case 'sheet':
      return arg ? <SheetDialog sheetId={arg} /> : null;
    case 'addView':
      return arg ? <AddViewDialog sheetId={arg} /> : null;
    case 'stampEditor':
      return <StampEditorDialog templateId={arg ?? ''} />;
    case 'titleData':
      return <TitleDataDialog />;
    case 'sheetTemplates':
      return <SheetTemplatesDialog sheetId={arg ?? ''} />;
    case 'sheetLayout':
      return arg ? <SheetLayoutDialog sheetId={arg} /> : null;
    case 'renumberSheets':
      return <RenumberSheetsDialog />;
    case 'wallTilt':
      return <WallTiltDialog />;
    case 'publish':
      return <PublishDialog />;
    case 'revision':
      return arg ? <RevisionDialog sheetId={arg} /> : null;
    case 'graphicsVisibility':
      return arg ? <GraphicsVisibilityDialog target={arg} /> : null;
    case 'projections':
      return arg ? <ProjectionsDialog target={arg} /> : null;
    case 'disciplineConfig':
      return <DisciplineConfigDialog />;
    // Uma janela só (penas) no lugar das de espessuras de linha, estilos de linha e conjuntos de penas: os três comandos da faixa a abrem.
    case 'lineWeights':
    case 'penSets':
      return <PenasDialog key="penas" />;
    case 'lineStyles':
      return <PenasDialog key="penas" abaInicial="avancado" />;
    case 'filledRegionTypes':
      return <FilledRegionTypesDialog />;
    case 'dxfLayers':
      return <DxfExportDialog />;
    case 'importCad':
      return <ImportCadDialog />;
    case 'importFurniture':
      return <ImportFurnitureDialog />;
    case 'manageCad':
      return <ManageCadDialog />;
    case 'redeDiagnostico':
      return <RedeDiagnosticoDialog />;
    case 'circuitos':
      return <CircuitosDialog />;
    case 'quantitativosEletricos':
      return <QuantitativosEletricosDialog />;
    case 'quantitativosHidraulicos':
      return <QuantitativosHidraulicosDialog />;
    case 'quadroDeCargas':
      return <QuadroDeCargasDialog />;
    case 'diagramaUnifilar':
      return <DiagramaUnifilarDialog />;
    case 'notasProjeto':
      return <NotasProjetoDialog />;
    case 'tabelasDimensionamento':
      return <TabelasDimensionamentoDialog />;
    case 'pecasDoTipo':
      return <PecasDoTipoDialog />;
    case 'aparelhoSanitario':
      return <PaletaAparelhos />;
    case 'sistemas':
      return <SistemasDialog />;
    case 'guia':
      return <GuiaDialog />;
    case 'etiquetasMep':
      return <EtiquetasMepDialog />;
    case 'experimentos':
      return <ExperimentosDialog />;
    case 'optionalComponents':
      // Só serve ao Render: com ele desligado na versão, o diálogo não abre por nenhum caminho.
      return renderHabilitado() ? <OptionalComponentsDialog /> : null;
    case 'about':
      return <SobreDialog />;
    case 'externalTools':
      return <ExternalToolsDialog />;
    case 'pluginDialog': // SUPLEMENTOS
      return <PluginDialog />;
    case 'pluginManager': // SUPLEMENTOS
      return <SupplementsDialog />;
    case 'pluginResult': // SUPLEMENTOS
      return <PluginResultDialog />;
    case 'pluginBatchPreview': // SUPLEMENTOS (fase I)
      return <PluginBatchPreviewDialog />;
    case 'pluginSchedule': // SUPLEMENTOS
      return <PluginSchedule />;
    case 'updatePrompt':
      return <AvisoAtualizacaoDialog />;
    case 'moveLevel':
      return <MoveLevelDialog onClose={() => useUi.setState({ dialog: null })} />;
    case 'levelMoveConflict':
      return <LevelMoveConflictDialog onClose={() => useUi.setState({ dialog: null, dialogArg: null })} />;
    case 'cotasAuto':
      return <AutoCotaDialog />;
    case 'selectLevels':
      return <SelectLevelsHost />;
    case 'salvarSemPasta':
      return <SalvarSemPastaDialog />;
    default:
      // Famílias de anotação (etiquetas, texto, cotas de nível/coordenada, nuvem, norte) e a tríade estrutural.
      return <DialogoExtra kind={d} arg={arg} />;
  }
}

/**
 * Área de desenho: escolhe entre o estado vazio, a prancha e o canvas. Fica num componente próprio para o `App` não
 * assinar o projeto inteiro só para saber se sobrou alguma aba válida (ver `useProjetoDerivado`).
 */
function Palco(): ReactElement {
  const openViews = useUi((s) => s.openViews);
  const vista = useUi((s) => s.view);
  const renderAtivo = renderViewAtiva({ view: vista, openViews });
  const renderAberto = openViews.some((v) => v.kind === 'render');
  // O painel ativo acompanha a vista ativa do app.
  useEffect(() => startPaneSync(), []);
  // Sem nenhuma aba válida, a área de desenho mostra o estado vazio (o navegador continua acessível).
  const semVistas = useProjetoDerivado((p) => !openViews.some((v) => tabOf(p, v) !== null));
  if (renderAtivo) {
    return (
      <main className="stage stage-render">
        <ViewTabs />
        {/* Palco inteiro: sem tutorial, sem ViewControlBar, sem PaneGrid e sem presença de colaboração (UI §4). */}
        <RenderView />
      </main>
    );
  }
  return (
    <main className="stage">
      <ViewTabs />
      {/* A1/`UI §3.4`: trocar de vista não desmonta a view Render; ela fica oculta, a sessão/backend
          continuam vivos e a prévia só pausa até a aba voltar. Fechar (`×`) passa por `closeTab`. */}
      {renderAberto && (
        <div className="rv-aba-oculta" hidden aria-hidden="true">
          <RenderView ativa={false} />
        </div>
      )}
      {/* O tutorial fica numa faixa própria acima da área de desenho (não cobre a planta nem recebe o clique). */}
      <div style={{ position: 'relative', minHeight: 0, flex: 1, display: 'flex', flexDirection: 'column' }}>
        <Tutorial />
        <div style={{ position: 'relative', minHeight: 0, flex: 1, display: 'grid' }}>
          {semVistas ? <EmptyViews /> : <PaneGrid />}
          {!semVistas && <CollabPresenceOverlay />}
        </div>
      </div>
      {!semVistas && <ViewControlBar />}
    </main>
  );
}

export function App(): ReactElement {
  const propsOpen = useUi((s) => s.propsOpen);
  const browserOpen = useUi((s) => s.browserOpen);
  const dock = useUi((s) => s.dock);
  const widths = dockWidths(propsOpen, browserOpen, dock);
  const theme = useUi((s) => s.theme);
  const dialog = useUi((s) => s.dialog);
  const tela = useUi((s) => s.tela);
  // Estado da vista: é o que a sessão da aba devolve depois de um F5 (projeto + vista + aba + nível).
  const vista = useUi((s) => s.view);
  const renderAtivo = useUi((s) => renderViewAtiva(s));
  const nivelAtivo = useUi((s) => s.levelId);
  const planKind = useUi((s) => s.planKind);
  const areaPlanId = useUi((s) => s.areaPlanId);
  const planViewId = useUi((s) => s.planViewId);
  const sectionId = useUi((s) => s.sectionId);
  const detalheElementId = useUi((s) => s.detalheElementId);
  const faceView = useUi((s) => s.faceView);
  const abas = useUi((s) => s.openViews);
  const lang = useI18n((s) => s.lang);
  // Com a aba de família à frente, as teclas do projeto (atalhos de ferramenta) não disparam por baixo dela.
  const familiaAberta = useFamilia((s) => s.aberta);
  const narrow = useNarrow();
  const chatAberto = useChat((s) => s.painelAberto);
  const chatLargura = useChat((s) => s.larguraPainel);
  const [viewportW, setViewportW] = useState(() => (typeof window !== 'undefined' ? window.innerWidth : 1366));
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const aoRedim = (): void => setViewportW(window.innerWidth);
    window.addEventListener('resize', aoRedim);
    return () => window.removeEventListener('resize', aoRedim);
  }, []);
  const chatW = !renderAtivo && !narrow ? larguraChatEfetiva(viewportW, widths.left, widths.right, chatLargura, chatAberto) : 0;
  // A restauração do projeto só acontece na montagem; a dica de status acompanha o idioma.
  const initialized = useRef(false);
  // Sessão da aba (F5): enquanto a retomada não termina, fica na tela neutra — nunca na Home.
  const [restaurando, setRestaurando] = useState(() => lerSessao() !== null);
  // A caixa de texto não entra em `dialog` (DialogKind); as teclas ficam presas a ela enquanto estiver aberta.
  const caixaTextoAberta = useCaixaDeTextoAberta();
  // Fatia A/B ligada e wasm ainda carregando: nenhuma geometria nem quantidade é calculada (nem pelo TypeScript) até ele chegar.
  const kernelPendente = useKernelPendente();

  // O host (artefato) pode ter definido data-theme: guardamos o valor original e o devolvemos em "sistema".
  const hostTheme = useRef<string | null>(document.documentElement.getAttribute('data-theme') === 'light' ? null : document.documentElement.getAttribute('data-theme'));
  // Antes da pintura: o `index.html` já entra com `data-theme="light"`; o efeito de layout troca para a escolha
  // manual (ou devolve o tema do host em "sistema") sem o flash escuro do `prefers-color-scheme`.
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') {
      if (hostTheme.current) root.setAttribute('data-theme', hostTheme.current);
      else root.removeAttribute('data-theme');
    } else root.setAttribute('data-theme', theme);
  }, [theme]);

  // Plugins que o usuário deixou habilitados reconectam ao abrir o app (nada é iniciado: só se conecta a porta local).
  useEffect(() => { pluginHost().start(); }, []);
  // WP-A0: `?bench=orbit` sem projeto aberto cria a casa e entra na vista 3D sozinho (medir WebKitGTK ×
  // Chrome sem automação). O efeito vive na raiz porque na tela de projetos o `ViewportCanvas` nem monta.
  useEffect(() => { autoPrepararBenchOrbita(); }, []);
  // SUPLEMENTOS: carrega os suplementos habilitados depois da primeira pintura (cada um com try/catch; falha não impede abrir o app).
  useEffect(() => { registrarLigadorDeRedePadrao(); startSupplements(); }, []);
  // Pré-aquece os workers das pranchas em ociosidade quando o projeto aberto possui folhas.
  const [temFolhas, setTemFolhas] = useState(() => Boolean(editor.project.sheets?.length));
  useEffect(() => editor.store.subscribe(() => {
    const agora = Boolean(editor.project.sheets?.length);
    setTemFolhas((antes) => (antes === agora ? antes : agora));
  }), []);
  useEffect(() => {
    if (tela !== 'editor' || !temFolhas) return;
    const id = window.setTimeout(() => {
      aquecerSheetPartsWorker();
      aquecerVista3dWorker();
    }, 150);
    return () => window.clearTimeout(id);
  }, [tela, temFolhas]);
  useCollabIntegration(vista, nivelAtivo, sectionId);

  // Retomada: só existe sessão quando a página foi recarregada (F5). Abrir a aba ou o programa de novo cai na tela de
  // projetos, que é onde o usuário escolhe o que abrir.
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    const sessao = typeof window !== 'undefined' && parseCollabUrlParams(window.location.search) ? null : lerSessao();
    if (!sessao) {
      setRestaurando(false);
      return;
    }
    void (async () => {
      try {
        const abriu = sessao.pasta ? (await editor.abrirDaBiblioteca(sessao.pasta)).ok : editor.restoreAutosave();
        if (!abriu) {
          // Projeto sumiu ou subiu no autosave: a tela de projetos resolve (com o card de recuperar, se houver).
          limparSessao();
          return;
        }
        // Planta de disciplina que não existe mais no projeto aberto vira planta padrão (vista ativa e abas).
        const s = sessaoNoProjeto(sessao, editor.project);
        useUi.setState({
          tela: 'editor', view: s.view, levelId: s.levelId, planKind: s.planKind as PlanKind, areaPlanId: s.areaPlanId, planViewId: s.planViewId ?? null, sectionId: s.sectionId,
          detalheElementId: s.detalheElementId ?? null,
          ...(s.faceView ? { faceView: s.faceView } : {}),
          ...(s.openViews.length ? { openViews: s.openViews as OpenView[] } : {}),
        });
      } finally {
        // Sucesso ou falha: a tela neutra sai; quem manda daqui em diante é o estado (`editor` ou `home`).
        setRestaurando(false);
      }
    })();
  }, []);

  // Guarda a sessão a cada mudança de vista/projeto: é o que o F5 reabre.
  useEffect(() => {
    if (tela !== 'editor') return;
    guardarSessao({ pasta: editor.pastaNaBiblioteca, view: vista, levelId: nivelAtivo, planKind, areaPlanId, ...(planViewId ? { planViewId } : {}), sectionId, ...(vista === 'detalhe' && detalheElementId ? { detalheElementId } : {}), ...(vista === 'face' && faceView ? { faceView } : {}), openViews: abas });
  }, [tela, vista, nivelAtivo, planKind, areaPlanId, planViewId, sectionId, detalheElementId, faceView, abas]);

  // Voltar de propósito para a tela de projetos encerra a sessão da aba: F5 ali continua na tela de projetos. Durante
  // a retomada o estado ainda é `home`, mas a sessão está sendo usada — não pode ser apagada agora.
  useEffect(() => {
    if (tela === 'home' && !restaurando) limparSessao();
  }, [tela, restaurando]);

  // Sair do editor (tela de projetos) é encerramento da view, não troca de vista: manda `bye`.
  useEffect(() => {
    if (tela !== 'editor') fecharIntegracaoRenderViewSeExistir();
  }, [tela]);

  // W10: projeto aberto e interface assentada → pré-aquece o sidecar e a cena do Render no ocioso (só desktop).
  useEffect(() => {
    if (tela !== 'editor' || restaurando) return;
    agendarPreAquecimentoRender();
  }, [tela, restaurando]);

  useEffect(() => {
    // A tela inicial de projetos é quem decide o que abrir (continuar o não salvo, um projeto da pasta ou um modelo).
    // Antes, o programa abria direto no último projeto do autosave.
    // A dica usa a sequência atual da parede (depende do perfil e da personalização); sem tecla, não cita letra.
    // Ao trocar o idioma a mensagem é montada de novo no idioma ativo, sem reabrir o projeto.
    const parede = atalhoAtual('wall');
    const status = lang === 'en'
      ? parede ? `Ready. Press ${parede} to draw walls, or select to edit.` : 'Ready. Pick a tool, or select to edit.'
      : parede ? `Pronto. Pressione ${parede} para desenhar paredes, ou selecione para editar.` : 'Pronto. Escolha uma ferramenta, ou selecione para editar.';
    useUi.setState({ status });
  }, [lang]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      // WP-A0: Ctrl+Shift+P liga/desliga o overlay de desempenho. Vale em qualquer tela e até com
      // foco em campo — é a única porta do diagnóstico no desktop, onde não há barra de endereço.
      if (isPerfShortcut(e)) {
        e.preventDefault();
        alternarPerf();
        return;
      }
      // SUPLEMENTOS (fase J): Alt+Shift+P abre o gerenciador (vale até com o foco num campo, mas não sobre outro diálogo).
      if (isManagerShortcut(e) && useUi.getState().tela !== 'home' && !dialog) {
        e.preventDefault();
        useUi.setState({ dialog: 'pluginManager', dialogArg: null });
        return;
      }
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA');
      // Na tela de projetos não há documento aberto: nenhum atalho do editor vale ali.
      if (useUi.getState().tela === 'home' || dialog || familiaAberta || caixaTextoAberta) return;
      // A view Render é dona do teclado (órbita/voo, 1/2, F/Home); os atalhos globais de salvar/
      // desfazer/refazer e ajuda continuam do app (`UI §6.4`). Precisa vir **antes** do filtro de
      // campos: Ctrl+S com o foco num campo do painel não pode abrir o "Salvar página" (M7).
      if (renderViewAtiva(useUi.getState())) {
        const acao = teclaDaViewRender(e, typing);
        if (acao === 'ignorar') return;
        const tratou = editor.key(e);
        if (tratou || acao === 'prevent') e.preventDefault();
        return;
      }
      if (typing) return;
      if (t?.tagName === 'BUTTON' && e.key === 'Enter') return;
      // Setas/Enter/Espaço com um <select> em foco operam a lista nativa: blur() fecharia a lista e o atalho comeria a tecla.
      if (teclaOperaSeletor(e, t)) return;
      if (t?.tagName === 'SELECT' || t?.tagName === 'BUTTON') {
        t.blur();
        if (e.key === ' ') e.preventDefault();
      }
      if (editor.key(e)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialog, familiaAberta, caixaTextoAberta]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent): void => {
      if (editor.store.dirty && editor.project.nextOrder > 1) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  // Aviso automático de versão nova (só desktop). A verificação manual do "Sobre" não depende disto.
  useEffect(() => {
    void verificarAvisoAoAbrir()
      .then((info) => {
        if (!info || useUi.getState().dialog !== null) return;
        definirAtualizacaoPendente(info);
        useUi.setState({ dialog: 'updatePrompt', dialogArg: null });
      })
      .catch(() => undefined);
  }, []);

  // Retomada em curso (F5 com projeto aberto): tela neutra, nunca a Home "piscando" antes do editor.
  if (restaurando) return <TelaDeAbertura />;

  // Tela inicial de projetos: o editor (faixa, palco, docks) só monta depois que um projeto é aberto ou criado.
  if (tela === 'home') return <HomeScreen />;

  // O editor monta quando o kernel Rust fica pronto: aí tudo é calculado de uma vez, pelo Rust.
  if (kernelPendente) return <TelaDeAbertura chave="kernel_calculando" />;

  return (
    <div className="app">
      <IconDefs />
      <TitleBar />
      <Ribbon />
      {/* View Render: opções, docks, gizmos e controles de edição saem do DOM (UI §4), não só ficam transparentes. */}
      {chromeDoEditorVisivel(renderAtivo ? 'render' : vista) && <OptionsBar />}
      <div className="workspace" style={{ gridTemplateColumns: renderAtivo ? 'minmax(0, 1fr)' : chatAberto && !narrow ? `${widths.left}px minmax(0, 1fr) ${widths.right}px ${chatW}px` : `${widths.left}px minmax(0, 1fr) ${widths.right}px` }}>
        {!renderAtivo && <Dock side="left" />}
        <Palco />
        {!renderAtivo && <Dock side="right" />}
        {!renderAtivo && chatAberto && (
          <ChatBoundary>
            <ChatPanel />
          </ChatBoundary>
        )}
        {!renderAtivo && narrow && (propsOpen || browserOpen || chatAberto) && (
          <div className="dock-scrim" aria-hidden="true" onPointerDown={() => { useUi.setState({ propsOpen: false, browserOpen: false }); useChat.getState().fecharPainel(); }} />
        )}
      </div>
      {/* Barra "Próximo passo" (0.2.9, M62): uma sugestão por vez, sem animação; some com "Ocultar guia". */}
      {!renderAtivo && <ProximoPassoBarra />}
      <StatusBar />
      {!renderAtivo && <PluginPanels />} {/* SUPLEMENTOS (fase H): painéis laterais persistentes */}
      <PluginErrorToast />
      <PluginIoProgress />
      <ChatRuntime />
      <PedidoExterno />
      <Dialogs />
      <RemoverSuplementoDialog />
      {/* A caixa de texto tem store próprio (não entra no DialogKind): aberta pela aba Anotar/painel do Texto. */}
      <TextDialog />
      {/* Preventivo de incêndio (0.2.9, M94 a M98): painel de conferência e cobertura na planta, com store próprio (fora do DialogKind). */}
      <PainelPreventivo />
      {/* Diálogos do terreno têm mini-store próprio (não entram no DialogKind): abertos pela faixa e pelas propriedades. */}
      <ImportTerrenoDialog />
      <LocalizacaoDialog />
      <BlenderRenderDialog />
      <TerrenoScheduleDialog />
      <LoteScheduleDialog />
      <LoteRumosDialog />
      <FileMenu />
      <IfcImportOverlay />
      <FamiliasImportadasDialog />
      <FamilyEditor />
      <OrcamentoProjeto />
      <TabelaFerrosPainel />
      <ResumoAcoPainel />
      <NegativaApoioJanela />
      <PaletaMoveis />
      <MontarFila />
      {/* Visualizador de mídia em tela cheia (W35c): portal acima do app inteiro. */}
      <VisualizadorTelaCheiaHost />
    </div>
  );
}
