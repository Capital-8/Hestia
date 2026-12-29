import { STAMP_FIELD_KEYS, type ProjectStampField, type StampFieldKey, type StampFieldRef } from '@hestia/model';
import { stampFieldLabel } from '@hestia/render';
import { t, type Lang } from './i18n.ts';

/**
 * Nome do campo nas listas do editor. "Título da prancha" (número, nome e disciplina) imprime o mesmo rótulo do nome
 * da prancha na folha; na lista os dois precisam ser distinguidos.
 */
export const stampFieldChoice = (k: StampFieldRef, lang: Lang, fields?: readonly ProjectStampField[]): string =>
  k === 'sheetTitle' ? t(lang, 'se31_field_sheet_title') : stampFieldLabel(k, lang, fields);

/**
 * Campos oferecidos nas listas. `sheetTitle` (o cabeçalho "número, nome e disciplina" dos selos antigos) tem o mesmo
 * sentido de `sheetName`: só aparece quando a célula ou o elemento já o usa.
 */
export const stampFieldKeysFor = (current?: StampFieldRef): readonly StampFieldKey[] =>
  STAMP_FIELD_KEYS.filter((k) => k !== 'sheetTitle' || current === 'sheetTitle');
