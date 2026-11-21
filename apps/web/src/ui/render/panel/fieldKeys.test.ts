/**
 * B1 — teclado dos campos (F1.15; `UI §7.2`/`§7.12`), sem DOM.
 *
 * O teste liga o controlador puro exatamente como `fields.tsx` liga: a tecla devolve a intenção e o
 * `blur` só confirma quando `Enter`/`Esc` ainda não resolveram o gesto. Assim, `Enter` = 1 commit,
 * `Esc` = 0 commits e sair do campo = 1 commit.
 */

import { describe, expect, it, vi } from 'vitest';
import { createFieldKeyController, fieldKeyIntent } from './fieldKeys.ts';

const harness = () => {
  const commit = vi.fn();
  const cancel = vi.fn();
  const preview = vi.fn();
  const keys = createFieldKeyController();
  const keyDown = (key: string): void => {
    const intent = keys.keyDown(key);
    if (intent === 'commit') commit();
    else if (intent === 'cancel') cancel();
    else if (intent === 'bump-up') preview(1);
    else if (intent === 'bump-down') preview(-1);
  };
  // Equivale ao `onBlur` dos campos: o `blur` pós-Enter/Esc não confirma de novo.
  const blur = (): void => {
    if (keys.blur()) commit();
  };
  return { commit, cancel, preview, keyDown, blur, keys };
};

describe('B1 — Enter/Esc não duplicam o commit', () => {
  it('mapeia as teclas do campo', () => {
    expect(fieldKeyIntent('Enter')).toBe('commit');
    expect(fieldKeyIntent('Escape')).toBe('cancel');
    expect(fieldKeyIntent('ArrowUp')).toBe('bump-up');
    expect(fieldKeyIntent('ArrowDown')).toBe('bump-down');
    expect(fieldKeyIntent('a')).toBe('ignore');
  });

  it('Enter confirma uma única vez, mesmo com o blur em seguida', () => {
    const field = harness();
    field.keyDown('Enter');
    field.blur();
    expect(field.commit).toHaveBeenCalledTimes(1);
    expect(field.cancel).not.toHaveBeenCalled();
  });

  it('Esc não confirma nada (o valor cancelado não vaza no blur)', () => {
    const field = harness();
    field.keyDown('Escape');
    field.blur();
    expect(field.commit).not.toHaveBeenCalled();
    expect(field.cancel).toHaveBeenCalledTimes(1);
  });

  it('sair do campo sem Enter/Esc confirma uma vez; digitar rearma o blur', () => {
    const field = harness();
    field.blur();
    expect(field.commit).toHaveBeenCalledTimes(1);

    field.keys.typed();
    field.blur();
    expect(field.commit).toHaveBeenCalledTimes(2);
  });

  it('setas só geram prévia, sem commit', () => {
    const field = harness();
    field.keyDown('ArrowUp');
    field.keyDown('ArrowDown');
    field.blur();
    expect(field.preview.mock.calls).toEqual([[1], [-1]]);
    // O blur após as setas, sem Enter/Esc, ainda confirma uma vez (como antes).
    expect(field.commit).toHaveBeenCalledTimes(1);
  });

  it('Enter seguido de um novo gesto confirma de novo (um gesto = um commit)', () => {
    const field = harness();
    field.keyDown('Enter');
    field.blur();
    field.keys.typed();
    field.keyDown('Enter');
    field.blur();
    expect(field.commit).toHaveBeenCalledTimes(2);
  });
});
