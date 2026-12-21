import {
  kindDoSeletorDetalheArmadura,
  newViewportId,
  partesDoDetalheArmadura,
  projectSheets,
  sheetOf,
  type Id,
  type ProjectStore,
  type Sheet,
  type SheetViewSource,
} from '@hestia/model';
import type { VistaDistribuivel } from '@hestia/render';
import { t, useI18n } from './i18n.ts';
import { newSheet } from './sheetActions.ts';
import { useUi } from './state.ts';
import { activateView } from './viewTabActions.ts';
import { ehElementoDetalhavel, marcaDoElementoDetalhavel } from './detalhamentoEstrutural.ts';
import {
  distribuirVistasDaPrancha,
  folhaDaPrancha,
  novaPranchaDoMolde,
  obstaculosDosViewports,
  vistaDeArmaduraDistribuivel,
  viewportDaVistaDistribuida,
  type VistaArmadura,
} from './distribuicaoVistasPrancha.ts';

export interface OpcoesColocarDetalhe {
  /** Prancha escolhida; ausente usa a aberta/última. */
  sheetId?: Id | null;
  /** Cria uma prancha nova mesmo havendo pranchas no projeto. */
  nova?: boolean;
  /** Data do carimbo (testes); ausente = hoje. */
  today?: Date;
}

export interface ResultadoColocarDetalhe {
  sheetId: Id;
  viewportIds: Id[];
  criouPrancha: boolean;
  /** Todas as folhas usadas (a primeira é `sheetId`). */
  sheetIds?: Id[];
}

/** Abre (ou ativa) a aba de desenho do detalhamento do elemento. */
export function abrirDetalheEstrutural(elementoId: Id): void {
  activateView({ kind: 'detalhe', elementId: elementoId });
}

/**
 * Coloca o detalhamento do elemento na prancha escolhida (ou numa nova): usa o distribuidor único de vistas sobre a
 * área útil da folha (margens e carimbo reais, preservando vistas existentes), escolhendo a maior escala padrão em que
 * as partes cabem e dividindo em folhas quando necessário. Um único passo de desfazer cria a prancha e as vistas.
 */
export function colocarDetalheNaPrancha(store: ProjectStore, elementoId: Id, opts: OpcoesColocarDetalhe = {}): ResultadoColocarDetalhe {
  const lang = useI18n.getState().lang;
  const project = store.project;
  const elemento = project.elements[elementoId];
  if (!elemento || !ehElementoDetalhavel(elemento)) {
    throw new Error(t(lang, 'det031_erro_missing'));
  }
  const viewBase: SheetViewSource = { kind: 'armaduraDetail', elementId: elementoId };
  const kind = kindDoSeletorDetalheArmadura(project, viewBase);
  const partes = kind ? partesDoDetalheArmadura(kind) : [];
  if (!kind || partes.length === 0) throw new Error(t(lang, 'det031_erro_sem_prancha'));

  let sheetId: Id | undefined;
  if (!opts.nova) {
    if (opts.sheetId && sheetOf(project, opts.sheetId)) sheetId = opts.sheetId;
    else {
      const st = useUi.getState();
      if (st.sheetId && sheetOf(project, st.sheetId)) sheetId = st.sheetId;
      else sheetId = projectSheets(project).at(-1)?.id;
    }
  }

  const marca = marcaDoElementoDetalhavel(elemento);
  const novaPrancha = (): Sheet => ({ ...newSheet(project, opts.today), name: t(lang, 'det031_prancha_nome', { marca }) });
  const fontePorId = new Map<string, SheetViewSource>();
  const vistas: VistaDistribuivel[] = partes.map((pt) => {
    const view: VistaArmadura = { kind: 'armaduraDetail', elementId: elementoId, part: pt.part };
    const id = `${elementoId}:${pt.part}`;
    fontePorId.set(id, view);
    return vistaDeArmaduraDistribuivel(project, view, id, elementoId);
  });
  let novaBase: Sheet | null = sheetId ? null : novaPrancha();
  let distribuicao;
  try {
    const alvo = sheetId ? sheetOf(project, sheetId)! : novaBase!;
    const obstaculos = sheetId ? obstaculosDosViewports(alvo.viewports) : undefined;
    distribuicao = distribuirVistasDaPrancha(vistas, folhaDaPrancha(project, alvo, obstaculos));
  } catch (e) {
    // Sem espaço livre na prancha existente (as vistas já ocupam a folha): o detalhe vai para uma prancha nova.
    if (!sheetId) throw new Error(t(lang, 'det031_erro_sem_prancha'));
    sheetId = undefined;
    novaBase = novaPrancha();
    try {
      distribuicao = distribuirVistasDaPrancha(vistas, folhaDaPrancha(project, novaBase, undefined));
    } catch {
      throw new Error(t(lang, 'det031_erro_sem_prancha'));
    }
  }

  const molde = sheetId ? sheetOf(project, sheetId)! : novaBase!;
  let criouPrancha = false;
  const sheetIds: Id[] = [];
  const viewportIds: Id[] = [];
  store.transaction(t(lang, 'det031_undo_colocar'), () => {
    for (const [i, folhaDist] of distribuicao.folhas.entries()) {
      const viewports = folhaDist.vistas.map((vd) => viewportDaVistaDistribuida(vd, fontePorId.get(vd.id)!, newViewportId()));
      if (i === 0 && sheetId) {
        for (const viewport of viewports) {
          store.exec({ type: 'addViewport', sheetId, viewport }, t(lang, 'cvs_undo_add_view'));
        }
        sheetIds.push(sheetId);
        viewportIds.push(...viewports.map((v) => v.id));
        continue;
      }
      let sheet: Sheet;
      if (i === 0) {
        sheet = { ...novaBase!, viewports };
        criouPrancha = true;
      } else {
        const nova = newSheet(store.project, opts.today);
        sheet = { ...novaPranchaDoMolde(molde, nova), viewports };
      }
      store.exec({ type: 'addSheet', sheet }, t(lang, 'cvs_undo_create_sheet'));
      sheetIds.push(sheet.id);
      viewportIds.push(...viewports.map((v) => v.id));
    }
  });
  return { sheetId: sheetIds[0]!, viewportIds, criouPrancha, sheetIds };
}
