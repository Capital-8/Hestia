/**
 * Confirmação e contagem dos resets do painel Render (F1.15; `UI §7.1`/`§7.12`).
 *
 * `UI §7.1`: o “↺ Tudo” sempre pede confirmação. `UI §7.12`: o reset de uma seção confirma quando
 * houver **mais de 3** campos alterados. Regras puras para o teste não depender de DOM/dialog.
 */

import { t, useI18n } from '../../../editor/i18n.ts';

/** Acima disto o reset de seção pede confirmação (`UI §7.12`). */
export const RESET_SECTION_CONFIRM_AFTER = 3;

const sameValue = (a: unknown, b: unknown): boolean => {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((value, index) => value === b[index]);
  return a === b;
};

/** Quantos dos `keys` divergem do padrão (arrays comparados por conteúdo, na ordem). */
export function countChanged(actual: object, defaults: object, keys: readonly string[]): number {
  const current = actual as Record<string, unknown>;
  const base = defaults as Record<string, unknown>;
  return keys.reduce((count, key) => (sameValue(current[key], base[key]) ? count : count + 1), 0);
}

/** O reset total sempre confirma; o de seção só acima do limite de `UI §7.12`. */
export function resetNeedsConfirmation(scope: 'all' | 'section', changed: number): boolean {
  return scope === 'all' || changed > RESET_SECTION_CONFIRM_AFTER;
}

export function resetConfirmMessage(scope: 'all' | 'section', changed: number): string {
  const lang = useI18n.getState().lang;
  return scope === 'all'
    ? t(lang, 'render.reset.all.confirm')
    : t(lang, 'render.reset.section.confirm', { n: changed });
}

/** `true` quando o reset pode seguir: sem confirmação necessária, ou com o usuário confirmando. */
export function requestReset(scope: 'all' | 'section', changed: number, confirm: (message: string) => boolean): boolean {
  if (!resetNeedsConfirmation(scope, changed)) return true;
  return confirm(resetConfirmMessage(scope, changed));
}
