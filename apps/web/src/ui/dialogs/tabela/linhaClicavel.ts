import type { HTMLAttributes, KeyboardEvent } from 'react';
import type { Id } from '@hestia/model';
import { t as translate, type Lang } from '../../../editor/i18n.ts';
import { mostrarElementos } from '../../../editor/mostrarElementos.ts';

/** Atributos de uma linha que leva ao desenho: clique ou Enter. Sem alvos, só a classe pedida. O estilo vem do `tabindex`. */
export function linhaClicavel(lang: Lang, classe: string, alvos?: () => readonly Id[]): HTMLAttributes<HTMLTableRowElement> {
  if (!alvos) return classe ? { className: classe } : {};
  return {
    ...(classe ? { className: classe } : {}),
    tabIndex: 0,
    title: translate(lang, 'tab31_row_hint'),
    // Texto sendo marcado para copiar não navega.
    onClick: () => {
      if (!globalThis.getSelection?.()?.toString()) mostrarElementos(alvos());
    },
    onKeyDown: (e: KeyboardEvent<HTMLTableRowElement>) => {
      if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.target !== e.currentTarget) return;
      e.preventDefault();
      e.stopPropagation();
      mostrarElementos(alvos());
    },
  };
}
