/**
 * TESTE DE TODAS AS JANELAS (docs/ui/kit-janelas.md). Cada janela alcançável pelo `switch` de diálogos do `App.tsx` (mais as
 * janelas do editor de famílias, que passam pela `Janela` de `familia/FamiliaJanela.tsx`) é renderizada no servidor
 * (`renderToStaticMarkup`) com um projeto mínimo e confere o padrão do kit:
 *  - renderiza sem lançar e devolve exatamente UMA moldura `kit-janela` com tamanho `t-P|M|G|XG`;
 *  - rodapé na ordem padrão (Excluir, Duplicar, Novo | extras, Cancelar, Aplicar, principal por último);
 *  - nenhum `style` inline além de variáveis CSS; nenhum `<input type="number">`, checkbox ou `<select>` fora do kit;
 *  - em inglês, os botões do rodapé não têm sobra de português.
 * As janelas que NÃO dá para renderizar no servidor estão em `NAO_RENDERIZAVEIS`, cada uma com o motivo (nada some em silêncio).
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type React from 'react';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FAMILIA_ARMARIO, emptyTitleBlock, makeMass, makeWall, projectGridTypes, secaoCirculo, type Sheet } from '@hestia/model';
import { validateManifestAny, type PluginManifestV2 } from '@hestia/plugin-api';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { editor } from '../../editor/controller.ts';
import { I18N, useI18n, type Lang } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { pedirAlerta, fecharAlerta } from '../../editor/alertaPrompt.ts';
import { pedirConfirmacao, responderConfirmacao } from '../../editor/confirmacaoPrompt.ts';
import { pedirConfirmacaoDegrauTelhado, responderDegrauTelhado } from '../../editor/roofStepPrompt.ts';
import { pedirConfirmacaoAreaMerge, responderAreaMerge } from '../../editor/areaMergePrompt.ts';
import { pedirConfirmacaoHostedLoss, responderHostedLoss } from '../../editor/hostedLossPrompt.ts';
import { setPluginResult } from '../../plugins/pluginResult.ts';
import { pluginRegistry } from '../../plugins/registry.ts';
import { definirAtualizacaoPendente } from '../../editor/atualizacao/ponte.ts';
import { AddViewDialog } from '../dialogs/AddViewDialog.tsx';
import { FilledRegionTypesDialog } from '../dialogs/FilledRegionTypesDialog.tsx';
import { ProjectionsDialog } from '../dialogs/ProjectionsDialog.tsx';
import { planDialogTarget } from '../../editor/viewIdentity.ts';
import { AlertaDialog } from '../dialogs/AlertaDialog.tsx';
import { AreaMergeDialog } from '../dialogs/AreaMergeDialog.tsx';
import { AutoCotaDialog } from '../dialogs/AutoCotaDialog.tsx';
import { AvisoAtualizacaoDialog } from '../dialogs/AvisoAtualizacaoDialog.tsx';
import { CeilingScheduleDialog } from '../dialogs/CeilingScheduleDialog.tsx';
import { CeilingTypeDialog } from '../dialogs/CeilingTypeDialog.tsx';
import { ConfirmacaoDialog } from '../dialogs/ConfirmacaoDialog.tsx';
import { DialogoExtra } from '../dialogs/DialogoExtra.tsx';
import { DimensionFamiliesDialog } from '../dialogs/DimensionFamiliesDialog.tsx';
import { DimensionSettingsDialog } from '../dialogs/DimensionSettingsDialog.tsx';
import { DisciplineConfigDialog } from '../dialogs/DisciplineConfigDialog.tsx';
import { DxfExportDialog } from '../dialogs/DxfExportDialog.tsx';
import { ExperimentosDialog } from '../dialogs/ExperimentosDialog.tsx';
import { ExternalToolsDialog } from '../dialogs/ExternalToolsDialog.tsx';
import { FloorScheduleDialog } from '../dialogs/FloorScheduleDialog.tsx';
import { FloorTypeDialog } from '../dialogs/FloorTypeDialog.tsx';
import { GraphicsVisibilityDialog } from '../dialogs/GraphicsVisibilityDialog.tsx';
import { GridTypeDialog } from '../dialogs/GridTypeDialog.tsx';
import { GuardaCorpoScheduleDialog } from '../dialogs/GuardaCorpoScheduleDialog.tsx';
import { HostedLossDialog } from '../dialogs/HostedLossDialog.tsx';
import { ImportCadDialog } from '../dialogs/ImportCadDialog.tsx';
import { ImportFurnitureDialog } from '../dialogs/ImportFurnitureDialog.tsx';
import { PenasDialog } from '../dialogs/penas/PenasDialog.tsx';
import { ManageCadDialog } from '../dialogs/ManageCadDialog.tsx';
import { MassParedesDialog } from '../dialogs/MassParedesDialog.tsx';
import { MassPisosDialog } from '../dialogs/MassPisosDialog.tsx';
import { MassScheduleDialog } from '../dialogs/MassScheduleDialog.tsx';
import { MassSecoesDialog } from '../dialogs/MassSecoesDialog.tsx';
import { MaterialsDialog } from '../dialogs/MaterialsDialog.tsx';
import { OpeningScheduleDialog } from '../dialogs/OpeningScheduleDialog.tsx';
import { QuadroDeCargasDialog } from '../dialogs/QuadroDeCargasDialog.tsx';
import { DiagramaUnifilarDialog } from '../circuitos/DiagramaUnifilarDialog.tsx';
import { NotasProjetoDialog } from '../dialogs/NotasProjetoDialog.tsx';
import { GuiaDialog } from '../guia/GuiaPainel.tsx';
import { TabelasDimensionamentoDialog } from '../circuitos/TabelasDimensionamentoDialog.tsx';
import { PecasDoTipoDialog } from '../dialogs/PecasDoTipoDialog.tsx';
import { PaletaAparelhos } from '../ribbon/PaletaAparelhos.tsx';
import { QuantitativosEletricosDialog } from '../dialogs/QuantitativosEletricosDialog.tsx';
import { QuantitativosHidraulicosDialog } from '../dialogs/QuantitativosHidraulicosDialog.tsx';
import { RedeDiagnosticoDialog } from '../dialogs/RedeDiagnosticoDialog.tsx';
import { OptionalComponentsDialog } from '../dialogs/OptionalComponentsDialog.tsx';
import { LevelsDialog, OpeningTypeDialog, ShortcutsDialog, StartDialog } from '../dialogs/OtherDialogs.tsx';
import { PluginResultDialog } from '../dialogs/PluginResultDialog.tsx';
import { PublishDialog } from '../dialogs/PublishDialog.tsx';
import { RampScheduleDialog } from '../dialogs/RampScheduleDialog.tsx';
import { RampTypeDialog } from '../dialogs/RampTypeDialog.tsx';
import { RenumberSheetsDialog } from '../dialogs/RenumberSheetsDialog.tsx';
import { RevisionDialog } from '../dialogs/RevisionDialog.tsx';
import { RoofScheduleDialog } from '../dialogs/RoofScheduleDialog.tsx';
import { RoofStepDialog } from '../dialogs/RoofStepDialog.tsx';
import { RoofTypeDialog } from '../dialogs/RoofTypeDialog.tsx';
import { RoomCategoriesDialog } from '../dialogs/RoomCategoriesDialog.tsx';
import { RoomScheduleDialog } from '../dialogs/RoomScheduleDialog.tsx';
import { SalvarSemPastaDialog } from '../dialogs/SalvarSemPastaDialog.tsx';
import { SelectLevelsDialog } from '../dialogs/SelectLevelsDialog.tsx';
import { SheetDialog } from '../dialogs/SheetDialog.tsx';
import { SheetLayoutDialog } from '../dialogs/SheetLayoutDialog.tsx';
import { SheetTemplatesDialog } from '../dialogs/SheetTemplatesDialog.tsx';
import { TitleDataDialog } from '../dialogs/TitleDataDialog.tsx';
import { StampEditorDialog } from '../dialogs/StampEditorDialog.tsx';
import { ShortcutsConfigDialog } from '../dialogs/ShortcutsConfigDialog.tsx';
import { SlabScheduleDialog } from '../dialogs/SlabScheduleDialog.tsx';
import { SlabTypeDialog } from '../dialogs/SlabTypeDialog.tsx';
import { SobreDialog } from '../dialogs/SobreDialog.tsx';
import { StairScheduleDialog } from '../dialogs/StairScheduleDialog.tsx';
import { StairTypeDialog } from '../dialogs/StairTypeDialog.tsx';
import { SupplementsDialog } from '../dialogs/SupplementsDialog.tsx';
import { UnitsDialog } from '../dialogs/UnitsDialog.tsx';
import { WallScheduleDialog } from '../dialogs/WallScheduleDialog.tsx';
import { VegetacaoScheduleDialog } from '../vegetacao/VegetacaoScheduleDialog.tsx';
import { WallTiltDialog } from '../dialogs/WallTiltDialog.tsx';
import { WallTypeDialog } from '../dialogs/WallTypeDialog.tsx';
import { GuardaCorpoTypeDialog } from '../dialogs/guardaCorpoType/index.tsx';
import { NormaGuardaCorpoDialog } from '../dialogs/normaGuardaCorpo/index.tsx';
import { LevelMoveConflictDialog } from '../LevelMoveConflictDialog.tsx';
import { MoveLevelDialog } from '../MoveLevel.tsx';
import { PluginDialog } from '../PluginDialog.tsx';
import { PluginSchedule } from '../PluginSchedule.tsx';
import { FamiliaAninhado } from '../familia/FamiliaAninhado.tsx';
import { FamiliaArquivo } from '../familia/FamiliaArquivo.tsx';
import { FamiliaCatalogo } from '../familia/FamiliaCatalogo.tsx';
import { FamiliaDialogos } from '../familia/FamiliaDialogos.tsx';
import { DialogoEncaixe } from '../familia/FamiliaEncaixe.tsx';
import { FamiliaLista } from '../familia/FamiliaLista.tsx';
import { DialogoLuz } from '../familia/FamiliaLuz.tsx';
import { FamiliaNovo } from '../familia/FamiliaNovo.tsx';
import { DialogoParametros } from '../familia/FamiliaParametros.tsx';
import { DialogoTipos } from '../familia/FamiliaTipos.tsx';
import { useFamilia, type DialogoFamilia } from '../familia/familiaStore.ts';
import { familiaDaBiblioteca, ID_QUADRO_ELETRICO, type Familia } from '@hestia/model';
import { JanelaMontarQuadro } from '../quadroJanela/JanelaMontarQuadro.tsx';

// `useProject` usa useSyncExternalStore sem snapshot de servidor: no SSR devolvemos o projeto direto (como os outros testes de diálogo).
vi.mock('../../editor/controller.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../editor/controller.ts')>();
  return { ...real, useProject: () => real.editor.project, useProjectVersion: () => real.editor.store.version };
});

// Os diálogos do app importam `useSyncExternalStore` de 'react' (sem snapshot de servidor): aqui o do cliente vale também no servidor.
vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  const vivo = ((subscribe: never, getSnapshot: never) => real.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)) as typeof real.useSyncExternalStore;
  return { ...real, useSyncExternalStore: vivo, default: { ...real, useSyncExternalStore: vivo } };
});

const noop = (): void => {};
const h = (c: unknown, props: Record<string, unknown> | null = null): ReactElement => createElement(c as never, props as never);

/** Uma janela do app: como montar (props e estado global mínimos) e, se precisar, o estado externo a preparar. */
interface Caso {
  /** `DialogKind` do switch do App (ou rótulo `fam:`/`sub:` para as janelas que não passam por ele). */
  nome: string;
  el: () => ReactElement;
  /** Prepara estado global; devolve a limpeza. */
  prep?: () => () => void;
}

/** Ids criados em `beforeAll` (o projeto de teste). */
const ID = { parede: 'wt_alv14', mass: 'ms_t1', sheet: 'sh_t1', gc: '' };
const primeiro = (o: Record<string, unknown> | undefined): string => Object.keys(o ?? {})[0] ?? 'x';

function prancha(): Sheet {
  return { id: ID.sheet, number: 'A-101', name: 'Planta', size: 'A3', orientation: 'landscape', margin: 10, titleBlock: { ...emptyTitleBlock(), project: 'Casa' }, viewports: [] };
}

/** Suplemento de teste com um diálogo e um quantitativo declarativos; `arg` é o que o switch passa em `dialogArg`. */
const manifestoJan = (): PluginManifestV2 => {
  const r = validateManifestAny({
    manifestVersion: 2, id: 'dev.t.jan', name: 'Janela de teste', version: '1.0.0', hestiaApi: '1.0', runtime: 'script', entry: 'main.js',
    capabilities: ['model.read', 'ui.dialogs', 'ui.commands', 'content.schedules'],
    contributes: {
      dialogs: [{ id: 'params', title: 'Parâmetros', fields: [{ key: 'nx', label: 'Colunas', type: 'number', default: 4 }, { key: 'ok', label: 'Ligado', type: 'bool' }], actions: [{ id: 'gerar', label: 'Run', run: { type: 'handler', ref: 'gerar' } }] }],
      schedules: [{ id: 's1', title: 'Paredes', source: 'wall', columns: [{ key: 'a', title: 'Comprimento', expr: { var: 'length' } }] }],
    },
  });
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.manifest;
};
const comPlugin = (arg: string) => (): (() => void) => {
  pluginRegistry.register(manifestoJan(), ['model.read', 'ui.dialogs', 'ui.commands', 'content.schedules']);
  useUi.setState({ dialogArg: arg });
  return () => {
    pluginRegistry.unregister('dev.t.jan');
    useUi.setState({ dialogArg: null });
  };
};
const comFamilia = (d: DialogoFamilia) => (): (() => void) => {
  useFamilia.getState().novaFamilia(structuredClone(FAMILIA_ARMARIO));
  useFamilia.getState().set({ dialogo: d });
  return () => useFamilia.getState().set({ dialogo: null });
};

/** Um quadro de distribuição no projeto de teste só enquanto a janela dele é montada (dois passos, desfeitos ao fim). */
const comQuadro = (): (() => void) => {
  const s = editor.store;
  const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO) as Familia);
  s.exec({ type: 'upsertFamily', family: familia });
  s.exec({ type: 'addComponent', component: { id: 'qd_t1', kind: 'component', familyId: familia.id, typeId: null, levelId: 'lv_0', x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1' } });
  return () => {
    s.undo();
    s.undo();
  };
};

/** O `switch` de diálogos do App: um caso por `DialogKind` (exceto os das exceções) e as janelas de família. */
function casos(): Caso[] {
  const tipo = (o: Record<string, unknown> | undefined): string => primeiro(o);
  return [
    { nome: 'wallType', el: () => h(WallTypeDialog, { typeId: ID.parede }) },
    { nome: 'floorType', el: () => h(FloorTypeDialog, { typeId: tipo(editor.project.floorTypes) }) },
    { nome: 'montarQuadro', prep: comQuadro, el: () => h(JanelaMontarQuadro, { quadroId: 'qd_t1', onFechar: () => undefined }) },
    { nome: 'floorSchedule', el: () => h(FloorScheduleDialog) },
    { nome: 'roomSchedule', el: () => h(RoomScheduleDialog) },
    { nome: 'roomCategories', el: () => h(RoomCategoriesDialog) },
    { nome: 'slabType', el: () => h(SlabTypeDialog, { typeId: tipo(editor.project.slabTypes) }) },
    { nome: 'slabSchedule', el: () => h(SlabScheduleDialog) },
    { nome: 'ceilingType', el: () => h(CeilingTypeDialog, { typeId: tipo(editor.project.ceilingTypes) }) },
    { nome: 'ceilingSchedule', el: () => h(CeilingScheduleDialog) },
    { nome: 'roofType', el: () => h(RoofTypeDialog, { typeId: tipo(editor.project.roofTypes) }) },
    { nome: 'roofSchedule', el: () => h(RoofScheduleDialog) },
    { nome: 'gridType', el: () => h(GridTypeDialog, { typeId: projectGridTypes(editor.project)[0]?.id ?? 'x' }) },
    { nome: 'stairType', el: () => h(StairTypeDialog, { typeId: tipo(editor.project.stairTypes) }) },
    { nome: 'stairSchedule', el: () => h(StairScheduleDialog) },
    { nome: 'rampType', el: () => h(RampTypeDialog, { typeId: tipo(editor.project.rampTypes) }) },
    { nome: 'guardaCorpoType', el: () => h(GuardaCorpoTypeDialog, { typeId: tipo(editor.project.tiposGuardaCorpo) }) },
    { nome: 'massSecoes', el: () => h(MassSecoesDialog, { massaId: ID.mass }) },
    { nome: 'normaGuardaCorpo', el: () => h(NormaGuardaCorpoDialog) },
    { nome: 'rampSchedule', el: () => h(RampScheduleDialog) },
    { nome: 'guardaCorpoSchedule', el: () => h(GuardaCorpoScheduleDialog) },
    { nome: 'vegetacaoSchedule', el: () => h(VegetacaoScheduleDialog) },
    { nome: 'massPisos', el: () => h(MassPisosDialog) },
    { nome: 'massParedes', el: () => h(MassParedesDialog) },
    { nome: 'massSchedule', el: () => h(MassScheduleDialog) },
    { nome: 'openingSchedule', el: () => h(OpeningScheduleDialog) },
    { nome: 'openingType', el: () => h(OpeningTypeDialog, { typeId: tipo(editor.project.openingTypes) }) },
    { nome: 'materials', el: () => h(MaterialsDialog) },
    { nome: 'levels', el: () => h(LevelsDialog) },
    { nome: 'units', el: () => h(UnitsDialog) },
    { nome: 'hostedLoss', el: () => h(HostedLossDialog), prep: () => { void pedirConfirmacaoHostedLoss([], 'perda'); return () => responderHostedLoss(false); } },
    { nome: 'confirmacao', el: () => h(ConfirmacaoDialog), prep: () => { void pedirConfirmacao('Tem certeza?'); return () => responderConfirmacao(false); } },
    { nome: 'roofStep', el: () => h(RoofStepDialog), prep: () => { void pedirConfirmacaoDegrauTelhado('degrau'); return () => responderDegrauTelhado(false); } },
    { nome: 'areaMerge', el: () => h(AreaMergeDialog), prep: () => { void pedirConfirmacaoAreaMerge({ keep: [], remove: [], mergedArea: 12, message: 'Fusão de áreas' }); return () => responderAreaMerge(false); } },
    { nome: 'alerta', el: () => h(AlertaDialog), prep: () => { pedirAlerta('Recusado'); return fecharAlerta; } },
    { nome: 'dimensions', el: () => h(DimensionSettingsDialog, { onApplyStyle: noop }) },
    { nome: 'dimensionFamilies', el: () => h(DimensionFamiliesDialog) },
    { nome: 'start', el: () => h(StartDialog) },
    { nome: 'shortcuts', el: () => h(ShortcutsDialog) },
    { nome: 'shortcutsConfig', el: () => h(ShortcutsConfigDialog) },
    { nome: 'schedule', el: () => h(WallScheduleDialog) },
    { nome: 'sheet', el: () => h(SheetDialog, { sheetId: ID.sheet }) },
    { nome: 'stampEditor', el: () => h(StampEditorDialog, { templateId: '' }) },
    { nome: 'titleData', el: () => h(TitleDataDialog) },
    { nome: 'sheetTemplates', el: () => h(SheetTemplatesDialog, { sheetId: ID.sheet }) },
    { nome: 'sheetLayout', el: () => h(SheetLayoutDialog, { sheetId: ID.sheet }) },
    { nome: 'addView', el: () => h(AddViewDialog, { sheetId: ID.sheet }) },
    { nome: 'renumberSheets', el: () => h(RenumberSheetsDialog) },
    { nome: 'wallTilt', el: () => h(WallTiltDialog) },
    { nome: 'publish', el: () => h(PublishDialog) },
    { nome: 'revision', el: () => h(RevisionDialog, { sheetId: ID.sheet }) },
    { nome: 'graphicsVisibility', el: () => h(GraphicsVisibilityDialog, { target: '3d' }) },
    { nome: 'disciplineConfig', el: () => h(DisciplineConfigDialog) },
    // Diálogos novos da 0.2.9 (#64b projeções, #68 tipos de região), registrados no inventário (dono 10/12).
    { nome: 'projections', el: () => h(ProjectionsDialog, { target: planDialogTarget('lv_0') }) },
    { nome: 'filledRegionTypes', el: () => h(FilledRegionTypesDialog) },
    { nome: 'lineWeights', el: () => h(PenasDialog) },
    { nome: 'penSets', el: () => h(PenasDialog) },
    { nome: 'lineStyles', el: () => h(PenasDialog, { abaInicial: 'avancado' }) },
    { nome: 'dxfLayers', el: () => h(DxfExportDialog) },
    { nome: 'importCad', el: () => h(ImportCadDialog) },
    { nome: 'importFurniture', el: () => h(ImportFurnitureDialog, { importFn: (() => Promise.reject(new Error('x'))) as never }) },
    { nome: 'manageCad', el: () => h(ManageCadDialog) },
    { nome: 'experimentos', el: () => h(ExperimentosDialog) },
    { nome: 'optionalComponents', el: () => h(OptionalComponentsDialog) },
    { nome: 'about', el: () => h(SobreDialog) },
    { nome: 'externalTools', el: () => h(ExternalToolsDialog) },
    { nome: 'pluginDialog', el: () => h(PluginDialog), prep: comPlugin('dev.t.jan:params') },
    { nome: 'pluginManager', el: () => h(SupplementsDialog) },
    { nome: 'pluginResult', el: () => h(PluginResultDialog), prep: () => { setPluginResult({ message: 'ok', pluginName: 'p' } as never); return () => setPluginResult(null); } },
    { nome: 'pluginSchedule', el: () => h(PluginSchedule), prep: comPlugin('dev.t.jan:s1') },
    { nome: 'updatePrompt', el: () => h(AvisoAtualizacaoDialog), prep: () => { definirAtualizacaoPendente({ versao: '9.9.9', notas: '' } as never); return () => definirAtualizacaoPendente(null); } },
    { nome: 'moveLevel', el: () => h(MoveLevelDialog, { onClose: noop }) },
    { nome: 'levelMoveConflict', el: () => h(LevelMoveConflictDialog, { onClose: noop }) },
    { nome: 'cotasAuto', el: () => h(AutoCotaDialog) },
    {
      nome: 'selectLevels',
      el: () => h(SelectLevelsDialog, { levels: editor.project.levels.map((l) => ({ id: l.id, name: l.name, elevation: l.elevation })), originLevelIds: [], elementCount: 3, initialSelected: [], initialLink: false, onCancel: noop, onPreview: noop, onPaste: noop }),
    },
    { nome: 'salvarSemPasta', el: () => h(SalvarSemPastaDialog) },
    { nome: 'redeDiagnostico', el: () => h(RedeDiagnosticoDialog) },
    { nome: 'quantitativosEletricos', el: () => h(QuantitativosEletricosDialog) },
    { nome: 'quantitativosHidraulicos', el: () => h(QuantitativosHidraulicosDialog) },
    { nome: 'quadroDeCargas', el: () => h(QuadroDeCargasDialog) },
    // Diagrama unifilar da 0.2.9 (frente dos circuitos), registrado no inventário do dono (11/12).
    { nome: 'diagramaUnifilar', el: () => h(DiagramaUnifilarDialog) },
    { nome: 'notasProjeto', el: () => h(NotasProjetoDialog) },
    { nome: 'guia', el: () => h(GuiaDialog) },
    { nome: 'tabelasDimensionamento', el: () => h(TabelasDimensionamentoDialog) },
    { nome: 'pecasDoTipo', el: () => h(PecasDoTipoDialog) },
    { nome: 'aparelhoSanitario', el: () => h(PaletaAparelhos) },
    // DialogoExtra: famílias de anotação, terreno/lote, tríade estrutural, colaboração.
    ...(['tagFamilies', 'roomLabelFamilies', 'tagAll', 'renumerarMarcas', 'textFamilies', 'spotFamilies', 'revisionCloudFamilies', 'northArrowFamilies', 'terrainTypes', 'terrainContourFamilies', 'terrainSpotFamilies', 'lotFamilies', 'columnSchedule', 'beamSchedule', 'footingSchedule', 'collab'] as const).map((k): Caso => ({ nome: k, el: () => h(DialogoExtra, { kind: k, arg: null }) })),
    { nome: 'columnType', el: () => h(DialogoExtra, { kind: 'columnType', arg: tipo(editor.project.columnTypes) }) },
    { nome: 'beamType', el: () => h(DialogoExtra, { kind: 'beamType', arg: tipo(editor.project.beamTypes) }) },
    { nome: 'footingType', el: () => h(DialogoExtra, { kind: 'footingType', arg: tipo(editor.project.footingTypes) }) },
    { nome: 'vegetacaoType', el: () => h(DialogoExtra, { kind: 'vegetacaoType', arg: 'ipe_amarelo' }) },
    { nome: 'pileType', el: () => h(DialogoExtra, { kind: 'pileType', arg: 'pt_conc_30' }) },
    // Editor de famílias: o roteador e cada janela (todas passam por FamiliaJanela).
    { nome: 'fam:parametros', el: () => h(DialogoParametros), prep: comFamilia('parametros') },
    { nome: 'fam:tipos', el: () => h(DialogoTipos), prep: comFamilia('tipos') },
    { nome: 'fam:encaixe', el: () => h(DialogoEncaixe), prep: comFamilia('encaixe') },
    { nome: 'fam:aninhado', el: () => h(FamiliaAninhado), prep: comFamilia('aninhado') },
    { nome: 'fam:pecas', el: () => h(FamiliaLista), prep: comFamilia('pecas') },
    { nome: 'fam:luz', el: () => h(DialogoLuz), prep: comFamilia('luz') },
    { nome: 'fam:catalogo', el: () => h(FamiliaCatalogo), prep: comFamilia('catalogo') },
    { nome: 'fam:novo', el: () => h(FamiliaNovo), prep: comFamilia('novo') },
    { nome: 'fam:arquivo', el: () => h(FamiliaArquivo), prep: comFamilia('arquivo') },
    { nome: 'fam:roteador-parametros', el: () => h(FamiliaDialogos), prep: comFamilia('parametros') },
  ];
}

/** Janelas do switch que não renderizam sozinhas no servidor, e por quê. Cada uma tem de ser real (o teste confere). */
const NAO_RENDERIZAVEIS: Record<string, string> = {
  circuitos: 'painel FLUTUANTE e não modal (a planta segue clicável), sem a moldura `Janela` do kit; classificado em MOLDURAS_PROPRIAS (kitAdocao).',
  sistemas: 'painel FLUTUANTE e não modal (navegador de sistemas), sem a moldura `Janela` do kit; classificado em MOLDURAS_PROPRIAS (kitAdocao).',
  etiquetasMep: 'painel FLUTUANTE e não modal (etiquetas da planta), sem a moldura `Janela` do kit; classificado em MOLDURAS_PROPRIAS (kitAdocao).',
  pluginBatchPreview: 'só existe com uma proposta pendente de um suplemento de script em execução (Worker); sem ela devolve null. Coberta pela regra de código (kitAdocao: Dialog + Rodape).',
};

/** Todos os `DialogKind` do switch, para garantir que nenhum ficou fora do teste (nem da lista de exceções). */
const KINDS_DO_SWITCH = [
  'projections', 'filledRegionTypes', 'montarQuadro',
  'wallType', 'floorType', 'floorSchedule', 'roomSchedule', 'roomCategories', 'slabType', 'slabSchedule', 'ceilingType', 'ceilingSchedule',
  'roofType', 'roofSchedule', 'gridType', 'stairType', 'stairSchedule', 'rampType', 'guardaCorpoType', 'massSecoes', 'normaGuardaCorpo',
  'rampSchedule', 'guardaCorpoSchedule', 'vegetacaoSchedule', 'massPisos', 'massParedes', 'massSchedule', 'openingSchedule', 'openingType', 'materials', 'levels',
  'units', 'hostedLoss', 'confirmacao', 'roofStep', 'alerta', 'areaMerge', 'dimensions', 'dimensionFamilies', 'start', 'shortcuts',
  'shortcutsConfig', 'schedule', 'sheet', 'stampEditor', 'sheetTemplates', 'titleData', 'sheetLayout', 'addView', 'renumberSheets', 'wallTilt', 'publish', 'revision', 'graphicsVisibility',
  'disciplineConfig', 'lineWeights', 'lineStyles', 'penSets', 'dxfLayers', 'importCad', 'importFurniture', 'manageCad', 'experimentos', 'optionalComponents',
  'about', 'externalTools', 'pluginDialog', 'pluginManager', 'pluginResult', 'pluginBatchPreview', 'pluginSchedule', 'updatePrompt', 'moveLevel',
  'levelMoveConflict', 'cotasAuto', 'selectLevels', 'salvarSemPasta', 'tagFamilies', 'roomLabelFamilies', 'tagAll', 'renumerarMarcas', 'textFamilies', 'spotFamilies',
  'revisionCloudFamilies', 'northArrowFamilies', 'terrainTypes', 'terrainContourFamilies', 'terrainSpotFamilies', 'lotFamilies', 'columnType',
  'beamType', 'footingType', 'pileType', 'vegetacaoType', 'columnSchedule', 'beamSchedule', 'footingSchedule', 'collab', 'guia',
  // MEP: janelas modais do kit e janelas flutuantes (ver NAO_RENDERIZAVEIS).
  'redeDiagnostico', 'quantitativosEletricos', 'quantitativosHidraulicos', 'quadroDeCargas', 'diagramaUnifilar', 'circuitos', 'sistemas', 'etiquetasMep',
  // MEP 0.2.9: notas de projeto.
  'notasProjeto', 'tabelasDimensionamento', 'pecasDoTipo', 'aparelhoSanitario',
] as const;

// ---- Análise do HTML -------------------------------------------------------------------------------------------------

const molduras = (html: string): string[] => [...html.matchAll(/class="dialog kit-janela (t-(?:P|M|G|XG))\b[^"]*"/g)].map((m) => m[1]!);
const todasClasses = (html: string): number => (html.match(/\bkit-janela\b/g) ?? []).length;

/** Miolo do rodapé (`kit-jfoot`), ou null. O rodapé não tem `div` aninhado além de `kit-rodape` e seus dois lados. */
function rodape(html: string): string | null {
  const i = html.indexOf('class="dfoot kit-jfoot"');
  if (i < 0) return null;
  const fim = html.indexOf('<span class="kit-jgrip', i);
  return html.slice(i, fim < 0 ? undefined : fim);
}

/** Botões do rodapé, em ordem: ação (`data-acao`, se vier do Rodape), classe e rótulo (texto sem tags). */
function botoes(foot: string): Array<{ acao: string | null; rotulo: string }> {
  return [...foot.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map((m) => ({
    acao: /data-acao="([a-z]+)"/.exec(m[1]!)?.[1] ?? null,
    rotulo: m[2]!.replace(/<[^>]*>/g, '').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim(),
  }));
}

const ORDEM = ['excluir', 'duplicar', 'novo', 'cancelar', 'aplicar', 'ok'] as const;

/** Problemas de estrutura do padrão do kit; vazio = tudo certo. */
export function problemas(html: string): string[] {
  const out: string[] = [];
  const ms = molduras(html);
  if (todasClasses(html) !== 1 || ms.length !== 1) out.push(`esperada 1 moldura kit-janela com tamanho, achei ${todasClasses(html)}/${ms.length}`);
  // Style inline: só variáveis CSS (`--x: v`).
  for (const m of html.matchAll(/\sstyle="([^"]*)"/g)) {
    const proibido = m[1]!.split(';').map((d) => d.trim()).filter((d) => d && !d.startsWith('--'));
    if (proibido.length) out.push(`style inline: ${proibido.join('; ')}`);
  }
  if (/<input\b[^>]*\btype="number"/.test(html)) out.push('input number cru');
  // Checkbox só dentro do Alternar (label.check); select só como Lista (kit-lista).
  for (const m of html.matchAll(/<(?:label class="check"[^>]*>\s*)?<input\b[^>]*\btype="checkbox"/g)) if (!m[0].startsWith('<label class="check"')) out.push('checkbox fora do Alternar');
  for (const m of html.matchAll(/<select\b[^>]*>/g)) if (!/kit-lista/.test(m[0])) out.push(`select fora da Lista: ${m[0].slice(0, 80)}`);
  // Rodapé na ordem padrão.
  const foot = rodape(html);
  if (foot !== null) {
    const bs = botoes(foot);
    const acoes = bs.map((b) => b.acao).filter((a): a is string => a !== null && (ORDEM as readonly string[]).includes(a));
    const idx = acoes.map((a) => ORDEM.indexOf(a as (typeof ORDEM)[number]));
    if (idx.some((v, i) => i > 0 && v < idx[i - 1]!)) out.push(`ordem do rodapé fora do padrão: ${acoes.join(',')}`);
    const ultimo = bs[bs.length - 1];
    if (!ultimo) out.push('rodapé sem botões');
    else if (ultimo.acao !== 'ok' && ultimo.acao !== 'fechar' && !(bs.length === 1 && ultimo.acao === 'cancelar')) out.push(`último botão do rodapé não é o principal: ${ultimo.acao ?? ultimo.rotulo}`);
    const iCancel = bs.findIndex((b) => b.acao === 'cancelar');
    if (iCancel >= 0 && bs.length > 1 && iCancel > bs.length - 2) out.push('Cancelar tem de vir antes do principal');
    if (acoes.includes('ok') && acoes.includes('fechar')) out.push('Fechar e OK juntos');
  }
  return out;
}

// ---- Preparo do projeto ---------------------------------------------------------------------------------------------

/**
 * No servidor o React usa o "snapshot de servidor" dos stores (zustand: o estado INICIAL; `useProjectVersion`: nenhum). Aqui a janela
 * tem de ver o estado de agora (idioma, diálogo aberto, família), então o snapshot de servidor passa a ser o do cliente.
 */
const reactReal = createRequire(import.meta.url)('react') as typeof React;
const useSesOriginal = reactReal.useSyncExternalStore;
function snapshotVivo(): void {
  // zustand (módulo externo) lê `React.useSyncExternalStore` na hora da chamada: troca na CJS real.
  reactReal.useSyncExternalStore = ((subscribe: never, getSnapshot: never) => useSesOriginal(subscribe, getSnapshot, getSnapshot)) as typeof React.useSyncExternalStore;
}

let lang0: Lang;
beforeAll(() => {
  snapshotVivo();
  lang0 = useI18n.getState().lang;
  const s = editor.store;
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w_t1', typeId: ID.parede, levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }) });
  s.exec({ type: 'addMass', mass: makeMass({ id: ID.mass, levelId: 'lv_0', name: 'Bulbo', secoes: [secaoCirculo(0, 3), secaoCirculo(8, 5)] }) });
  s.exec({ type: 'addSheet', sheet: prancha() });
});
afterAll(() => {
  reactReal.useSyncExternalStore = useSesOriginal;
  useI18n.setState({ lang: lang0 });
});

function renderizar(c: Caso, lang: Lang): string {
  useI18n.setState({ lang });
  const limpa = c.prep?.();
  try {
    return renderToStaticMarkup(c.el());
  } finally {
    limpa?.();
    useI18n.setState({ lang: 'pt' });
  }
}

describe('todas as janelas: padrão do kit (renderização no servidor)', () => {
  it('a lista de DialogKind do teste é a do switch real do App e do DialogoExtra', () => {
    const raiz = new URL('../../', import.meta.url);
    const app = readFileSync(new URL('App.tsx', raiz), 'utf8');
    const extra = readFileSync(new URL('ui/dialogs/DialogoExtra.tsx', raiz), 'utf8');
    const trecho = app.slice(app.indexOf('function Dialogs()'), app.indexOf('function Palco()'));
    const reais = new Set([...trecho.matchAll(/case '(\w+)':/g), ...extra.matchAll(/case '(\w+)':/g)].map((m) => m[1]!));
    expect([...reais].sort()).toEqual([...KINDS_DO_SWITCH].sort());
  });

  it('o teste cobre todos os DialogKind do switch do App (ou os lista como exceção)', () => {
    const cobertos = new Set(casos().map((c) => c.nome));
    const faltam = KINDS_DO_SWITCH.filter((k) => !cobertos.has(k) && !(k in NAO_RENDERIZAVEIS));
    expect(faltam).toEqual([]);
    for (const k of Object.keys(NAO_RENDERIZAVEIS)) expect(KINDS_DO_SWITCH as readonly string[], `exceção desconhecida: ${k}`).toContain(k);
  });

  for (const c of casos()) {
    it(`${c.nome}: renderiza no padrão (pt)`, () => {
      const html = renderizar(c, 'pt');
      expect(html.length, 'devolveu vazio (null)').toBeGreaterThan(0);
      expect([...new Set(problemas(html))].join('\n')).toBe('');
    });
  }

  // Inglês: nenhum botão do rodapé fica em português, e todo rótulo vem do dicionário (kit_* ou chave própria da janela).
  const PT_PROIBIDO = ['Cancelar', 'Fechar', 'Aplicar', 'Excluir', 'Duplicar', 'Novo', 'Salvar', 'Criar', 'Adicionar', 'Remover', 'Restaurar', 'Abrir', 'Importar', 'Exportar', 'Sim', 'Não', 'Aceitar', 'Continuar', 'Voltar', 'Gerar'];
  const valoresEn = new Set(Object.values(I18N.en).map((v) => String(v)));
  const modelosEn = [...valoresEn].filter((v) => v.includes('{')).map((v) => new RegExp(`^${v.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{[^}]+\}/g, '.*')}$`));
  const doDicionario = (r: string): boolean => r === '' || valoresEn.has(r) || modelosEn.some((re) => re.test(r)) || /^[\d\s.,%+\-–—×()/·…↑↓←→▲▼✕✓+]+$/.test(r);

  for (const c of casos()) {
    it(`${c.nome}: em inglês segue o padrão e o rodapé não tem português`, () => {
      const html = renderizar(c, 'en');
      expect([...new Set(problemas(html))].join('\n')).toBe('');
      const foot = rodape(html);
      const rotulos = foot === null ? [] : botoes(foot).map((b) => b.rotulo);
      expect(rotulos.filter((r) => PT_PROIBIDO.includes(r)), 'rótulo em português').toEqual([]);
      expect(rotulos.filter((r) => !doDicionario(r)), 'rótulo que não vem do dicionário (en)').toEqual([]);
    });
  }
});
