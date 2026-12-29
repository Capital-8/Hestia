import {
  isBeam, isCeiling, isColumn, isFloor, isFooting, isOpening, isPile, isRamp, isRoof, isSlab, isStair, isTerrain, isWall,
  type Element, type Id, type Ramp, type Wall,
} from '@hestia/model';
import { TerrainRegionTool, type PredefinicaoRegiao, type ToolEnv } from '@hestia/tools';
import { setDock } from '../../../editor/dockActions.ts';
import type { DockPanel } from '../../../editor/dockLayout.ts';
import { editor } from '../../../editor/controller.ts';
import { lerCollabExperimental } from '../../../editor/preferenciasCollab.ts';
import { renderHabilitado } from '../../../editor/recursos.ts';
import { useUi, type DialogKind } from '../../../editor/state.ts';
import { codificarDialogoDeTipo } from '../../../editor/dialogoDeTipo.ts';
import { planViewIdDe } from '../../../editor/viewIdentity.ts';
import { applyDrop } from '../../dockDrag.ts';
import { gridToolOf } from '../../gridUi.ts';
import { t, type Txt } from '../model.ts';
import type { ActionDef, RibbonCtx } from './ctx.ts';

/** Liga a ferramenta Região de terreno numa predefinição (Subdivisão, Plataforma ou Região nivelada); `porElemento` só vale na plataforma. */
export function ativarRegiao(predef: PredefinicaoRegiao, porElemento = false): void {
  editor.setTool('terrainRegion');
  const ativa = editor.activeTool;
  if (!(ativa instanceof TerrainRegionTool)) return;
  ativa.definirPredefinicao(predef);
  if (porElemento) ativa.definirPorElemento(true);
}

/** A ferramenta Região de terreno está ativa nesta predefinição (e, na plataforma, neste modo "Por elemento")? */
export const regiaoAtiva = (predef: PredefinicaoRegiao, porElemento = false) => (c: RibbonCtx): boolean => {
  const ativa = editor.activeTool;
  return c.tool === 'terrainRegion' && ativa instanceof TerrainRegionTool && ativa.predefinicao === predef && ativa.porElemento === porElemento;
};

/** A região nasce sobre um terreno: sem terreno no projeto, o botão explica o que fazer antes. */
export const semTerrenoNoProjeto = (c: RibbonCtx): Txt | false =>
  Object.values(c.p.elements).some(isTerrain) ? false : t('Crie um terreno antes (Topografia).', 'Create a terrain first (Toposurface).');

/** Leva o painel para o outro dock (esquerdo <-> direito), pela mesma regra de soltura do arraste. */
export function flipSide(panel: DockPanel): void {
  const d = useUi.getState().dock;
  setDock(applyDrop(d, panel, d.sides[panel] === 'left' ? 'right' : 'left'));
}

export const openDialog = (dialog: DialogKind, dialogArg: string | null = null): (() => void) => () => useUi.setState({ dialog, dialogArg });

/** Diálogo "Propriedades de tipo" do que está selecionado ou do que a ferramenta ativa vai criar. */
export function typeDialogFor(c: RibbonCtx): { dialog: DialogKind; arg: string } | null {
  const o = c.options;
  if (c.tool !== 'select') {
    switch (c.tool) {
      case 'wall': return { dialog: 'wallType', arg: o.wallTypeId };
      case 'door': return { dialog: 'openingType', arg: o.doorTypeId };
      case 'window': return { dialog: 'openingType', arg: o.windowTypeId };
      case 'floor': return { dialog: 'floorType', arg: o.floorTypeId };
      case 'slab': case 'slope': return { dialog: 'slabType', arg: o.slabTypeId };
      case 'ceiling': return o.ceilingTypeId ? { dialog: 'ceilingType', arg: o.ceilingTypeId } : null;
      case 'roof': case 'roofextrusion': case 'roofarrow': return o.roofTypeId ? { dialog: 'roofType', arg: o.roofTypeId } : null;
      case 'stair': case 'stairrun': return o.stair?.typeId ? { dialog: 'stairType', arg: o.stair.typeId } : null;
      case 'grid': return { dialog: 'gridType', arg: gridToolOf(o, c.p).typeId };
      case 'column': return { dialog: 'columnType', arg: o.columnTypeId ?? Object.keys(c.p.columnTypes ?? {})[0] ?? '' };
      case 'beam': return { dialog: 'beamType', arg: o.beamTypeId ?? Object.keys(c.p.beamTypes ?? {})[0] ?? '' };
      case 'footing': return { dialog: 'footingType', arg: o.footingTypeId ?? Object.keys(c.p.footingTypes ?? {})[0] ?? '' };
      case 'ramp': {
        const id = o.ramp?.typeId ?? Object.keys(c.p.rampTypes)[0];
        return id ? { dialog: 'rampType', arg: id } : null;
      }
      default: return null;
    }
  }
  const e: Element | undefined = c.selection.map((id) => c.p.elements[id]).find((x): x is Element => !!x);
  if (!e) return null;
  const tipoId = (e as { typeId?: string }).typeId;
  if (!tipoId) return null;
  const arg = codificarDialogoDeTipo(tipoId, c.selection.length === 1 ? e.id : null);
  if (isWall(e)) return { dialog: 'wallType', arg };
  if (isOpening(e)) return { dialog: 'openingType', arg: e.typeId };
  if (isFloor(e)) return { dialog: 'floorType', arg };
  if (isSlab(e)) return { dialog: 'slabType', arg };
  if (isCeiling(e)) return { dialog: 'ceilingType', arg: e.typeId };
  if (isRoof(e)) return { dialog: 'roofType', arg: e.typeId };
  if (isStair(e)) return { dialog: 'stairType', arg: e.typeId };
  if (isRamp(e)) return { dialog: 'rampType', arg: e.typeId };
  if (isColumn(e)) return { dialog: 'columnType', arg };
  if (isBeam(e)) return { dialog: 'beamType', arg };
  if (isFooting(e)) return { dialog: 'footingType', arg };
  if (isPile(e)) return { dialog: 'pileType', arg };
  return null;
}

export const planOrSection = (c: RibbonCtx): boolean => c.view === 'plan' || c.view === 'section';
export const noSel = (c: RibbonCtx): Txt | false => (c.selection.length === 0 ? t('Selecione elementos primeiro.', 'Select elements first.') : false);

/** Copiar/Recortar só valem para o que o buffer leva; forro, anotação, grade e id inexistente ficam de fora. */
export const naoTransferivel = (verbo: 'Copiar' | 'Recortar'): Txt =>
  verbo === 'Copiar'
    ? t(
      'Copiar só vale para paredes, pisos, lajes, telhados, escadas, rampas, ambientes e aberturas hospedadas (com a parede selecionada).',
      'Copy only works for walls, floors, slabs, roofs, stairs, ramps, rooms and hosted openings (with the host wall selected).',
    )
    : t(
      'Recortar só vale para paredes, pisos, lajes, telhados, escadas, rampas, ambientes e aberturas hospedadas (com a parede selecionada).',
      'Cut only works for walls, floors, slabs, roofs, stairs, ramps, rooms and hosted openings (with the host wall selected).',
    );

export const stairsIn = (c: RibbonCtx): Array<{ typeId: Id }> => c.selection.map((id) => c.p.elements[id]).filter(isStair);
export const rampsIn = (c: RibbonCtx): Ramp[] => c.selection.map((id) => c.p.elements[id]).filter(isRamp);
export const wallsIn = (c: RibbonCtx): Wall[] => c.selection.map((id) => c.p.elements[id]).filter(isWall);

export function thinTarget(): { levelId: Id; planId?: Id } | 'section' {
  const ui = useUi.getState();
  return ui.view === 'section' ? 'section' : { levelId: ui.levelId, planId: planViewIdDe(ui) };
}

export const sched = (label: Txt, dialog: DialogKind): ActionDef => ({ label, icon: 'schedule', run: openDialog(dialog) });

/** Motivo dos botões do Render enquanto o recurso está desligado na versão (`editor/recursos.ts`). */
export const renderDesligado = (): Txt | false =>
  renderHabilitado() ? false : t('Render em tempo real chega na versão 0.2.9', 'Real-time render arrives in version 0.2.9');
export const collabDisabled = (): Txt | false =>
  (lerCollabExperimental() ? false : t('Recurso experimental desativado em Experimentais.', 'Experimental feature disabled in Experiments.'));

/** Ambiente mínimo das ações de conjunto: elas leem a seleção e gravam comandos de componente. */
export const envDeConjunto = (): ToolEnv => ({
  project: () => editor.project, levelId: () => useUi.getState().levelId, selection: () => useUi.getState().selection,
  setSelection: (ids) => useUi.setState({ selection: ids }), exec: (c) => editor.store.exec(c),
  transaction: (label, fn, session) => editor.store.transaction(label, fn, session),
  metersPerPixel: () => 1, gridStep: () => useUi.getState().gridStep, say: (m) => useUi.setState({ status: m }),
  done: () => editor.setTool('select'), options: () => useUi.getState().options,
});
