import { formatQuantity, unitsOf, type Project } from '@hestia/model';
import type { useT } from '../../editor/i18n.ts';

/* Seções e metros com o separador decimal do idioma ("2,5 mm²"). */ // units-ok: comentário do código, não é texto de interface

export const decimais = (v: number | string, t: ReturnType<typeof useT>['t']): string => String(v).replace('.', t('qmj_decimal'));

/** Comprimento da lista de compra na unidade do projeto; sem ajuste no projeto, o separador do idioma. */
export function comprimento(p: Pick<Project, 'settings'>, m: number, t: ReturnType<typeof useT>['t']): string {
  const decimalSymbol = p.settings.units?.decimalSymbol ?? (t('qmj_decimal') === '.' ? '.' : ',');
  return formatQuantity(unitsOf(p), 'length', m, { trim: true, decimalSymbol });
}
