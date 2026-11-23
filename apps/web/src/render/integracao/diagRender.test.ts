import { afterEach, describe, expect, it, vi } from 'vitest';
import { capturarErrosNaoTratados, diag, reiniciarCapturaDeErrosParaTeste } from './diagRender.ts';

type Globais = { __TAURI_INTERNALS__?: { invoke?: (c: string, a?: Record<string, unknown>) => Promise<unknown> } };

afterEach(() => {
  delete (globalThis as Globais).__TAURI_INTERNALS__;
  reiniciarCapturaDeErrosParaTeste();
  vi.restoreAllMocks();
});

describe('diagRender', () => {
  it('sem o app desktop vira console.debug e não lança', () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    expect(() => diag('abrir: begin')).not.toThrow();
    expect(debug).toHaveBeenCalledTimes(1);
    expect(String(debug.mock.calls[0]?.[1])).toMatch(/^\[\+\d+ms\] abrir: begin$/);
  });

  it('no desktop chama render_diag com a linha e o carimbo de tempo', () => {
    const invoke = vi.fn(async (_comando: string, _args?: Record<string, unknown>) => undefined);
    (globalThis as Globais).__TAURI_INTERNALS__ = { invoke };
    diag('settings ok');
    expect(invoke).toHaveBeenCalledTimes(1);
    const [comando, args] = invoke.mock.calls[0] as [string, { linha: string }];
    expect(comando).toBe('render_diag');
    expect(args.linha).toMatch(/^\[\+\d+ms\] settings ok$/);
  });

  it('se o invoke lançar ou rejeitar, o diagnóstico engole o erro', async () => {
    (globalThis as Globais).__TAURI_INTERNALS__ = { invoke: () => Promise.reject(new Error('IPC caiu')) };
    expect(() => diag('x')).not.toThrow();
    (globalThis as Globais).__TAURI_INTERNALS__ = {
      invoke: () => {
        throw new Error('síncrono');
      },
    };
    expect(() => diag('y')).not.toThrow();
    await Promise.resolve();
  });

  it('captura erros e promessas rejeitadas da janela uma única vez', () => {
    const invoke = vi.fn(async (_comando: string, _args?: Record<string, unknown>) => undefined);
    (globalThis as Globais).__TAURI_INTERNALS__ = { invoke };
    const ouvintes: Record<string, (e: unknown) => void> = {};
    const janela = { addEventListener: (t: string, f: (e: unknown) => void) => void (ouvintes[t] = f) };
    capturarErrosNaoTratados(janela);
    capturarErrosNaoTratados(janela);
    ouvintes.error?.({ message: 'boom', filename: 'a.js', lineno: 7 });
    ouvintes.unhandledrejection?.({ reason: new Error('nunca resolveu') });
    const linhas = invoke.mock.calls.map((c) => (c[1] as { linha: string }).linha);
    expect(linhas[0]).toMatch(/erro não tratado: boom @ a\.js:7$/);
    expect(linhas[1]).toMatch(/promessa rejeitada: nunca resolveu$/);
    expect(Object.keys(ouvintes).sort()).toEqual(['error', 'unhandledrejection']);
  });
});
