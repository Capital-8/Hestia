import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAvisoDesfazer } from './familiaAvisoDesfazer.ts';

beforeEach(() => {
  vi.useFakeTimers();
  useAvisoDesfazer.getState().fechar();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('faixa de desfazer', () => {
  it('some ao fim de 5 s por padrão', () => {
    useAvisoDesfazer.getState().mostrar('Peça excluída', () => {});
    vi.advanceTimersByTime(4999);
    expect(useAvisoDesfazer.getState().texto).toBe('Peça excluída');
    vi.advanceTimersByTime(1);
    expect(useAvisoDesfazer.getState().texto).toBeNull();
    expect(useAvisoDesfazer.getState().desfazer).toBeNull();
  });

  it('um novo mostrar cancela o temporizador anterior', () => {
    useAvisoDesfazer.getState().mostrar('primeiro', () => {}, 5000);
    vi.advanceTimersByTime(3000);
    useAvisoDesfazer.getState().mostrar('segundo', () => {}, 5000);
    vi.advanceTimersByTime(3000);
    expect(useAvisoDesfazer.getState().texto).toBe('segundo');
    vi.advanceTimersByTime(2000);
    expect(useAvisoDesfazer.getState().texto).toBeNull();
  });

  it('fechar limpa na hora e a ação guardada é a que foi passada', () => {
    let desfeito = 0;
    useAvisoDesfazer.getState().mostrar('x', () => { desfeito += 1; }, 8000);
    useAvisoDesfazer.getState().desfazer?.();
    expect(desfeito).toBe(1);
    useAvisoDesfazer.getState().fechar();
    expect(useAvisoDesfazer.getState().texto).toBeNull();
  });
});
