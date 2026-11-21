/**
 * M3 — confirmação do reset (F1.15; `UI §7.1`/`§7.12`), sem DOM.
 *
 * Total sempre pergunta; seção pergunta só acima de 3 campos alterados. O diálogo é injetado, então o
 * teste prova a decisão sem `window.confirm`.
 */

import { describe, expect, it, vi } from 'vitest';
import {
  RESET_SECTION_CONFIRM_AFTER,
  countChanged,
  requestReset,
  resetNeedsConfirmation,
} from './reset.ts';

describe('M3 — reset total e de seção pedem confirmação', () => {
  it('conta só os campos que divergem do padrão (arrays por conteúdo)', () => {
    const defaults = { width: 1920, height: 1080, formats: ['png'], alpha: true, dir: undefined };
    expect(countChanged({ ...defaults }, defaults, ['width', 'height', 'formats', 'alpha', 'dir'])).toBe(0);
    expect(
      countChanged({ ...defaults, width: 3840, formats: ['png', 'exr'], dir: '/tmp/x' }, defaults, [
        'width',
        'height',
        'formats',
        'alpha',
        'dir',
      ]),
    ).toBe(3);
  });

  it('seção só confirma acima do limite de UI §7.12; total confirma sempre', () => {
    expect(resetNeedsConfirmation('section', RESET_SECTION_CONFIRM_AFTER)).toBe(false);
    expect(resetNeedsConfirmation('section', RESET_SECTION_CONFIRM_AFTER + 1)).toBe(true);
    expect(resetNeedsConfirmation('all', 0)).toBe(true);
  });

  it('não grava quando o usuário recusa e grava quando aceita', () => {
    const confirm = vi.fn<(message: string) => boolean>(() => false);
    expect(requestReset('all', 0, confirm)).toBe(false);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0]?.[0]).toContain('Restaurar todos');

    const refused = vi.fn<(message: string) => boolean>(() => false);
    expect(requestReset('section', 4, refused)).toBe(false);
    expect(refused).toHaveBeenCalledTimes(1);

    const accepted = vi.fn<(message: string) => boolean>(() => true);
    expect(requestReset('all', 2, accepted)).toBe(true);
    expect(accepted).toHaveBeenCalledTimes(1);
  });

  it('reset de seção com até 3 campos alterados segue sem diálogo', () => {
    const confirm = vi.fn<(message: string) => boolean>(() => false);
    expect(requestReset('section', 3, confirm)).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });
});
