import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  alternarArmaduras,
  alternarIsolamentoArmaduras,
  assinarModoArmaduras,
  definirModoArmaduras,
  getModoArmaduras,
  modoArmadurasValido,
  useArmadurasVisiveis,
} from './armadurasVisiveis.ts';

beforeEach(() => {
  definirModoArmaduras('off');
});

describe('estado nativo de visualização das armaduras', () => {
  it('alterna Mostrar/Ocultar entre off e sobrepor', () => {
    expect(getModoArmaduras()).toBe('off');
    expect(alternarArmaduras()).toBe('sobrepor');
    expect(getModoArmaduras()).toBe('sobrepor');
    expect(alternarArmaduras()).toBe('off');
    expect(alternarArmaduras()).toBe('sobrepor');
    // "Ocultar" a partir de isolar também desliga.
    definirModoArmaduras('isolar');
    expect(alternarArmaduras()).toBe('off');
  });

  it('Isolar entra direto em isolar a partir de off e volta para sobrepor', () => {
    expect(alternarIsolamentoArmaduras()).toBe('isolar');
    expect(getModoArmaduras()).toBe('isolar');
    expect(alternarIsolamentoArmaduras()).toBe('sobrepor');
    expect(getModoArmaduras()).toBe('sobrepor');
    expect(alternarIsolamentoArmaduras()).toBe('isolar');
  });

  it('notifica assinantes só quando o modo muda e ignora valores inválidos', () => {
    const cb = vi.fn();
    const off = assinarModoArmaduras(cb);
    definirModoArmaduras('sobrepor');
    definirModoArmaduras('sobrepor');
    expect(cb).toHaveBeenCalledTimes(1);
    definirModoArmaduras('isolar');
    expect(cb).toHaveBeenCalledTimes(2);
    expect(definirModoArmaduras('invalido' as never)).toBe('isolar');
    expect(cb).toHaveBeenCalledTimes(2);
    expect(useArmadurasVisiveis.getState().modo).toBe('isolar');
    off();
    alternarArmaduras();
    expect(cb).toHaveBeenCalledTimes(2);
  });

  it('valida os três modos', () => {
    expect(modoArmadurasValido('off')).toBe(true);
    expect(modoArmadurasValido('sobrepor')).toBe(true);
    expect(modoArmadurasValido('isolar')).toBe(true);
    expect(modoArmadurasValido('outro')).toBe(false);
    expect(modoArmadurasValido(null)).toBe(false);
  });
});
