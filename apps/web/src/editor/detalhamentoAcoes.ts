import {
  kindDoSeletorDetalheArmadura,
  partesDoDetalheArmadura,
  projectSheets,
  sheetOf,
  type Id,
  type ProjectStore,
  type SheetViewSource,
} from '@hestia/model';
import { t, useI18n } from './i18n.ts';
import { newSheet } from './sheetActions.ts';
import { insertViewsWithMode } from './sheetInsertPreview.ts';
import { useUi } from './state.ts';
import { activateView } from './viewTabActions.ts';
import { ehElementoDetalhavel, marcaDoElementoDetalhavel } from './detalhamentoEstrutural.ts';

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
}

/** Abre (ou ativa) a aba de desenho do detalhamento do elemento. */
export function abrirDetalheEstrutural(elementoId: Id): void {
  activateView({ kind: 'detalhe', elementId: elementoId });
}

/**
 * Coloca o detalhamento do elemento na prancha escolhida (ou numa nova): reutiliza a ligação "Detalhe de armadura" da
 * prancha (cada parte entra com a escala de convenção dela). Um único passo de desfazer cria a prancha e as vistas.
 */
export function colocarDetalheNaPrancha(store: ProjectStore, elementoId: Id, opts: OpcoesColocarDetalhe = {}): ResultadoColocarDetalhe {
  const lang = useI18n.getState().lang;
  const project = store.project;
  const elemento = project.elements[elementoId];
  if (!elemento || !ehElementoDetalhavel(elemento)) {
    throw new Error(t(lang, 'det031_erro_missing'));
  }
  const view: SheetViewSource = { kind: 'armaduraDetail', elementId: elementoId };
  const kind = kindDoSeletorDetalheArmadura(project, view);
  if (!kind || partesDoDetalheArmadura(kind).length === 0) throw new Error(t(lang, 'det031_erro_sem_prancha'));

  let sheetId: Id | undefined;
  if (!opts.nova) {
    if (opts.sheetId && sheetOf(project, opts.sheetId)) sheetId = opts.sheetId;
    else {
      const st = useUi.getState();
      if (st.sheetId && sheetOf(project, st.sheetId)) sheetId = st.sheetId;
      else sheetId = projectSheets(project).at(-1)?.id;
    }
  }

  let criouPrancha = false;
  let viewportIds: Id[] = [];
  let alvo: Id = sheetId ?? '';
  store.transaction(t(lang, 'det031_undo_colocar'), () => {
    if (!alvo) {
      const base = newSheet(store.project, opts.today);
      const marca = marcaDoElementoDetalhavel(elemento);
      const sheet = { ...base, name: t(lang, 'det031_prancha_nome', { marca }) };
      store.exec({ type: 'addSheet', sheet }, t(lang, 'cvs_undo_create_sheet'));
      alvo = sheet.id;
      criouPrancha = true;
    }
    viewportIds = insertViewsWithMode(store, alvo, [view], 'natural');
  });
  return { sheetId: alvo, viewportIds, criouPrancha };
}
