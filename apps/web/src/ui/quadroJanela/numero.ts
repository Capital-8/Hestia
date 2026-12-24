import type { useT } from '../../editor/i18n.ts';

/* Seções e metros com o separador decimal do idioma ("2,5 mm²"). */

export const decimais = (v: number | string, t: ReturnType<typeof useT>['t']): string => String(v).replace('.', t('qmj_decimal'));
