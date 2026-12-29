import {
  definicaoDoDetalhePreventivo,
  sheetInnerBox,
  sheetOf,
  tDoModelo,
  valorDetalhePreventivoIssue,
  type Id,
  type ProjectStore,
  type SheetViewport,
  type SheetViewSource,
} from '@hestia/model';
import { viewportModelPoint } from '@hestia/render';
import { t, useI18n } from './i18n.ts';
import { contentSizeMm } from './sheetInsert.ts';

/**
 * Edição dos detalhes construtivos do preventivo na prancha: os valores (mm) e o "você está aqui" do plano de emergência.
 * Cada gesto é UM comando `updateViewport` (um Ctrl+Z); a caixa da vista acompanha o novo tamanho do desenho e continua
 * centrada no mesmo ponto. Só a vista editada é redesenhada: as outras ficam no cache.
 */

type ViewDetalhe = Extract<SheetViewSource, { kind: 'detalhePreventivo' }>;
type ViewPlano = Extract<SheetViewSource, { kind: 'planoEmergencia' }>;

const SIZE_EPS = 1e-6;

/** Caixa nova para a vista, centrada no centro da antiga e encolhida até caber na área de desenho. */
function caixaAtualizada(store: ProjectStore, sheetId: Id, viewportId: Id, view: SheetViewSource): { at: { x: number; y: number }; size: { w: number; h: number } } | null {
  const sheet = sheetOf(store.project, sheetId);
  const vp = sheet?.viewports.find((v) => v.id === viewportId);
  if (!sheet || !vp) return null;
  const inner = sheetInnerBox(sheet);
  const want = contentSizeMm(store.project, view, vp.scale);
  const w = Math.max(1, Math.min(want.w, inner.x1 - inner.x0));
  const h = Math.max(1, Math.min(want.h, inner.y1 - inner.y0));
  const cx = vp.at.x + vp.size.w / 2;
  const cy = vp.at.y + vp.size.h / 2;
  const at = {
    x: Math.min(Math.max(cx - w / 2, inner.x0), inner.x1 - w),
    y: Math.min(Math.max(cy - h / 2, inner.y0), inner.y1 - h),
  };
  if (Math.abs(w - vp.size.w) < SIZE_EPS && Math.abs(h - vp.size.h) < SIZE_EPS) return { at: vp.at, size: vp.size };
  return { at, size: { w, h } };
}

function gravar(store: ProjectStore, sheetId: Id, viewportId: Id, view: SheetViewSource, rotulo: string): string | null {
  const vp = sheetOf(store.project, sheetId)?.viewports.find((v) => v.id === viewportId);
  const caixa = caixaAtualizada(store, sheetId, viewportId, view);
  if (!caixa) return t(useI18n.getState().lang, 'cvs_sheet_missing_err');
  const patch: Partial<Omit<SheetViewport, 'id'>> = { view, at: caixa.at, size: caixa.size };
  if (vp && !vp.anchorModel) patch.anchorModel = viewportModelPoint(store.project, vp);
  store.exec({ type: 'updateViewport', sheetId, id: viewportId, patch }, rotulo);
  return null;
}

const vistaDe = <K extends SheetViewSource['kind']>(store: ProjectStore, sheetId: Id, viewportId: Id, kind: K): Extract<SheetViewSource, { kind: K }> | null => {
  const view = sheetOf(store.project, sheetId)?.viewports.find((v) => v.id === viewportId)?.view;
  return view && view.kind === kind ? (view as Extract<SheetViewSource, { kind: K }>) : null;
};

/** Troca um valor (mm) do detalhe. Devolve o motivo da recusa (idioma ativo) ou null. Valor fora da faixa não grava. */
export function definirValorDoDetalhe(store: ProjectStore, sheetId: Id, viewportId: Id, chave: string, valor: number): string | null {
  const lang = useI18n.getState().lang;
  const view = vistaDe(store, sheetId, viewportId, 'detalhePreventivo');
  if (!view) return tDoModelo(lang, 'md_prev_detalhe_missing');
  const motivo = valorDetalhePreventivoIssue(view.detalhe, chave, valor, lang);
  if (motivo) return motivo;
  const next: ViewDetalhe = { ...view, valores: { ...(view.valores ?? {}), [chave]: valor } };
  return gravar(store, sheetId, viewportId, next, t(lang, 'prevd_undo_valor'));
}

/** Volta todos os valores do detalhe para os típicos. */
export function restaurarValoresDoDetalhe(store: ProjectStore, sheetId: Id, viewportId: Id): string | null {
  const lang = useI18n.getState().lang;
  const view = vistaDe(store, sheetId, viewportId, 'detalhePreventivo');
  if (!view) return tDoModelo(lang, 'md_prev_detalhe_missing');
  if (!view.valores || Object.keys(view.valores).length === 0) return null;
  const { valores: _descartado, ...resto } = view;
  void _descartado;
  return gravar(store, sheetId, viewportId, resto as ViewDetalhe, t(lang, 'prevd_undo_restaurar'));
}

/** Define qual "você está aqui" o plano de emergência mostra (undefined = todos). */
export function definirAquiDoPlano(store: ProjectStore, sheetId: Id, viewportId: Id, aquiId: Id | undefined): string | null {
  const lang = useI18n.getState().lang;
  const view = vistaDe(store, sheetId, viewportId, 'planoEmergencia');
  if (!view) return tDoModelo(lang, 'md_level_missing');
  const { aquiId: _antigo, ...resto } = view;
  void _antigo;
  const next: ViewPlano = aquiId ? { ...resto, aquiId } : resto;
  return gravar(store, sheetId, viewportId, next, t(lang, 'prevd_undo_aqui'));
}

/** Valor atual de um parâmetro (o editado ou o padrão), para os campos da tela. */
export function valorAtualDoParametro(view: ViewDetalhe, chave: string): number {
  const editado = view.valores?.[chave];
  return editado ?? definicaoDoDetalhePreventivo(view.detalhe).parametros.find((q) => q.id === chave)?.padrao ?? 0;
}
