import {
  PEN_KEYS,
  defaultPenTable,
  graphicsOf,
  penTablePreset,
  samePenTable,
  type PenEntry,
  type PenKey,
  type PenMode,
  type PenTable,
  type PenTablePresetId,
  type ProjectStore,
} from '@hestia/model';
import type { GraphicsEdit } from './graphicsActions.ts';
import { t, useI18n } from './i18n.ts';
import type { Dict } from './i18n.ts';

/**
 * Edições da tabela única de penas (janela de penas). Cada função é UM comando `setProjectGraphics`, portanto um passo de
 * desfazer; sem mudança real não grava nada. As linhas do patch substituem a entrada (valor, cor e traço), por isso
 * "restaurar" também tira a cor e o traço próprios.
 */

const OK: GraphicsEdit = { ok: true, error: null };
type Label = keyof Dict;

const failed = (e: unknown): GraphicsEdit => ({ ok: false, error: e instanceof Error ? e.message : t(useI18n.getState().lang, 'eds_msg_graphics_invalid') });

/** Tabela efetiva do projeto, ou `undefined` no projeto antigo (que ainda usa a tabela de 16 pesos). */
export const tabelaDoProjeto = (store: Pick<ProjectStore, 'project'>): PenTable | undefined => graphicsOf(store.project).penTable;

function gravar(store: ProjectStore, antes: PenTable | undefined, depois: PenTable, label: Label): GraphicsEdit {
  if (antes && samePenTable(antes, depois)) return OK;
  try {
    store.exec({ type: 'setProjectGraphics', patch: { penTable: depois } } as never, label, useI18n.getState().lang);
    return OK;
  } catch (e) {
    return failed(e);
  }
}

/** Troca o valor (mm em 1:100) de uma ou mais linhas de uma vez: um passo de desfazer para todas. */
export function setPenValues(store: ProjectStore, values: ReadonlyMap<PenKey, number>): GraphicsEdit {
  const atual = tabelaDoProjeto(store);
  if (!atual) return OK;
  const rows = { ...atual.rows };
  for (const [k, mm] of values) rows[k] = { ...rows[k], mm };
  return gravar(store, atual, { mode: atual.mode, rows }, 'pen_undo_values');
}

/** Cor e traço de uma linha (`undefined` volta ao do tema / ao da linha). */
export function setPenStyle(store: ProjectStore, keys: readonly PenKey[], style: Pick<PenEntry, 'color' | 'dash'>): GraphicsEdit {
  const atual = tabelaDoProjeto(store);
  if (!atual) return OK;
  const rows = { ...atual.rows };
  for (const k of keys) {
    const { mm } = rows[k];
    rows[k] = { mm, ...(style.color ? { color: style.color } : {}), ...(style.dash ? { dash: style.dash } : {}) };
  }
  return gravar(store, atual, { mode: atual.mode, rows }, 'pen_undo_style');
}

/** Modo de escala: espessura igual em todas as escalas ou ajustada pela escala. */
export function setPenMode(store: ProjectStore, mode: PenMode): GraphicsEdit {
  const atual = tabelaDoProjeto(store);
  if (!atual) return OK;
  return gravar(store, atual, { mode, rows: atual.rows }, 'pen_undo_mode');
}

/** Restaura os valores iniciais das linhas dadas (valor, cor e traço). */
export function restorePenRows(store: ProjectStore, keys: readonly PenKey[]): GraphicsEdit {
  const atual = tabelaDoProjeto(store);
  if (!atual) return OK;
  const padrao = defaultPenTable(atual.mode);
  const rows = { ...atual.rows };
  for (const k of keys) rows[k] = { ...padrao.rows[k] };
  return gravar(store, atual, { mode: atual.mode, rows }, 'pen_undo_restore');
}

/** Restaura a tabela inteira (mantém o modo de escala escolhido). */
export const restoreAllPens = (store: ProjectStore): GraphicsEdit => restorePenRows(store, PEN_KEYS);

/**
 * Projeto antigo: passa a usar a tabela nova (padrão, igual em todas as escalas). É a única ação que muda o desenho de um projeto que não
 * tinha a tabela; antes dela, nada muda.
 */
export function applyNewPenTable(store: ProjectStore, mode: PenMode = 'fixed'): GraphicsEdit {
  if (tabelaDoProjeto(store)) return OK;
  return gravar(store, undefined, defaultPenTable(mode), 'pen_undo_apply_table');
}

/** Conjunto pronto (padrão, leve ou forte) na tabela do projeto, mantendo o modo de escala. */
export function applyPenPreset(store: ProjectStore, id: PenTablePresetId): GraphicsEdit {
  const atual = tabelaDoProjeto(store);
  return gravar(store, atual, penTablePreset(id, atual?.mode ?? 'fixed'), 'pen_undo_preset');
}

/** Substitui a tabela inteira (conjunto do usuário). */
export function applyPenTable(store: ProjectStore, table: PenTable): GraphicsEdit {
  return gravar(store, tabelaDoProjeto(store), table, 'pen_undo_preset');
}

/** Guarda a tabela atual como conjunto do usuário (junto com os pesos antigos, para o conjunto abrir em qualquer projeto). */
export function savePenTableSet(store: ProjectStore, name: string): GraphicsEdit & { id: string | null } {
  const lang = useI18n.getState().lang;
  const g = graphicsOf(store.project);
  if (!g.penTable) return { ok: false, error: t(lang, 'eds_msg_graphics_invalid'), id: null };
  const usados = store.project.penSets ?? {};
  let n = 1;
  while (Object.prototype.hasOwnProperty.call(usados, `ps_${n}`)) n += 1;
  const id = `ps_${n}`;
  try {
    store.exec(
      { type: 'savePenSet', penSet: { id, name: name.trim(), lineWeights: g.lineWeights, categories: g.categories, estiloPrancha: false, penTable: g.penTable } },
      'eds_undo_save_pen_set',
      lang,
    );
    return { ok: true, error: null, id };
  } catch (e) {
    return { ...failed(e), id: null };
  }
}
