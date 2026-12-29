import type { ReactNode } from 'react';
import type { Quantity, ResolvedUnits } from '@hestia/model';
import type { I18N } from '../../../editor/i18n.ts';
import { scheduleCell, scheduleHeader } from '../scheduleUnits.ts';

/** Definição de coluna de dados, como os diálogos declaram. */
export interface DefColuna<R> {
  key: keyof R & string;
  labelKey: keyof typeof I18N.pt;
  /** Presente nas colunas numéricas: casas decimais e alinhamento à direita. */
  decimals?: number;
  /** Grandeza da coluna: converte o valor SI para a unidade do projeto. */
  quantity?: Quantity;
  /** Fator entre o valor da linha e o SI do formatador (inclinação em % guardada como fração). */
  factor?: number;
  sortable?: boolean;
  classe?: string;
  /** Grandeza somável (mesmas colunas que o engine totaliza). Nunca espessura, altura, largura ou inclinação. */
  somavel?: boolean;
}

/** Coluna pronta para a tela. */
export interface ColunaTela<R> {
  id: string;
  titulo: string;
  num?: boolean;
  ordenavel?: boolean;
  classe?: string;
  celula: (r: R) => ReactNode;
  dica?: (r: R) => string | undefined;
  /** Grandeza somável (subtotais e total). Sem isto a coluna nunca é somada (espessura, altura, inclinação). */
  soma?: (r: R) => number | null;
  formatoSoma?: (v: number) => ReactNode;
}

/** Converte as definições em colunas de tela, com cabeçalho na unidade do projeto. */
export function colunasDaTela<R>(defs: readonly DefColuna<R>[], units: ResolvedUnits, t: Record<string, string>, vazio = ''): ColunaTela<R>[] {
  const formatar = (c: DefColuna<R>, v: number): ReactNode => (c.quantity ? scheduleCell(units, c.quantity, v * (c.factor ?? 1), c.decimals) : String(v));
  return defs.map((c) => ({
    id: c.key,
    titulo: c.quantity ? scheduleHeader(units, t[c.labelKey]!, c.quantity) : t[c.labelKey]!,
    num: c.decimals !== undefined,
    ordenavel: c.sortable !== false,
    classe: c.classe,
    celula: (r: R): ReactNode => {
      const v: unknown = r[c.key];
      if (v === null || v === undefined || v === '') return vazio;
      if (typeof v !== 'number') return v as ReactNode;
      return formatar(c, v);
    },
    ...(c.somavel ? { soma: (r: R): number | null => (r[c.key] === null || r[c.key] === undefined ? null : Number(r[c.key])), formatoSoma: (v: number): ReactNode => formatar(c, v) } : {}),
  }));
}
