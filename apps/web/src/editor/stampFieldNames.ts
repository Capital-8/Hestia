import type { ProjectStampField, StampFieldRef } from '@hestia/model';
import { stampFieldLabel } from '@hestia/render';
import { t, type Lang } from './i18n.ts';

/**
 * Nome do campo nas listas do editor. "Título da prancha" (número, nome e disciplina) imprime o mesmo rótulo do nome
 * da prancha na folha; na lista os dois precisam ser distinguidos.
 */
export const stampFieldChoice = (k: StampFieldRef, lang: Lang, fields?: readonly ProjectStampField[]): string =>
  k === 'sheetTitle' ? t(lang, 'se31_field_sheet_title') : stampFieldLabel(k, lang, fields);
