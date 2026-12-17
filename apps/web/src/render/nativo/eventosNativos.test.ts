/**
 * Testes da assinatura e do repasse dos eventos da prévia nativa (r09).
 *
 * Convenção do repositório (ambiente `node`, sem jsdom): a assinatura é conferida com `listen`
 * injetado (e com os globais Tauri simulados), e o repasse ao controlador com dublês que registram
 * os eventos já convertidos. Valores de referência são literais, calculados à mão.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  assinarEventosNativos,
  inputParaPonteiro,
  inputParaRoda,
  listenPadrao,
  repassarInputParaEntrada,
  validarEstado,
  validarInput,
  validarStats,
  type DonoEntradaNativa,
  type InputRenderNativo,
  type ListenNativo,
} from './eventosNativos.ts';
import type { EventoPonteiro, EventoRoda } from '../camera/eventos.ts';

/** `render:input` validado com defaults do contrato (down em 100,20 com o botão esquerdo). */
function input(over: Partial<InputRenderNativo> = {}): InputRenderNativo {
  return {
    kind: 'down',
    x: 100,
    y: 20,
    button: 0,
    buttons: 1,
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
    deltaX: 0,
    deltaY: 0,
    t: 0,
    ...over,
  };
}

/** `listen` falso: registra `(evento → ouvinte)` e rastreia os cancelamentos por nome. */
function listenFalso() {
  const ouvintes = new Map<string, (payload: unknown) => void>();
  const cancelados: string[] = [];
  const listen = vi.fn<ListenNativo>((evento, ouvinte) => {
    ouvintes.set(evento, ouvinte);
    return Promise.resolve(() => {
      cancelados.push(evento);
    });
  });
  return {
    listen,
    cancelados,
    disparar(evento: string, payload: unknown): void {
      ouvintes.get(evento)?.(payload);
    },
  };
}

const ESTADO_VALIDO = { mode: 'refining', samples: 320, targetSamples: 1024 } as const;
const STATS_VALIDOS = { fps: 59.9, frameMs: 16.7, gpuMs: null, renderScale: 1, width: 1280, height: 720 } as const;
const INPUT_VALIDO = input({ ctrl: true, x: 100.5, y: 50.25, t: 42 });

describe('assinarEventosNativos — assinatura e cancelamento', () => {
  it('assina os três eventos com os nomes do host', () => {
    const falso = listenFalso();
    const cancelar = assinarEventosNativos(
      { onState: vi.fn(), onStats: vi.fn(), onInput: vi.fn() },
      { obterListen: () => falso.listen },
    );
    expect(falso.listen.mock.calls.map(([evento]) => evento)).toEqual(['render:state', 'render:stats', 'render:input']);
    expect(typeof cancelar).toBe('function');
  });

  it('cancela cada assinatura exatamente uma vez e é idempotente', async () => {
    const falso = listenFalso();
    const cancelar = assinarEventosNativos(
      { onState: vi.fn(), onStats: vi.fn(), onInput: vi.fn() },
      { obterListen: () => falso.listen },
    );
    await Promise.resolve();
    cancelar();
    cancelar();
    expect(falso.cancelados).toEqual(['render:state', 'render:stats', 'render:input']);
  });

  it('cancelar antes da promessa resolver cancela quando ela chega', async () => {
    let liberar!: (c: () => void) => void;
    const pendente = new Promise<() => void>((resolver) => {
      liberar = resolver;
    });
    const listen = vi.fn<ListenNativo>(() => pendente);
    const cancelar = vi.fn();
    const cancelarPonte = assinarEventosNativos({ onState: vi.fn() }, { obterListen: () => listen });
    cancelarPonte();
    liberar(cancelar);
    await pendente;
    expect(cancelar).toHaveBeenCalledTimes(1);
  });

  it('listen que rejeita não vira erro e o cancelamento continua inofensivo', async () => {
    const listen = vi.fn<ListenNativo>((evento) =>
      evento === 'render:stats' ? Promise.reject(new Error('sem canal')) : Promise.resolve(() => undefined),
    );
    let cancelar = (): void => undefined;
    expect(() => {
      cancelar = assinarEventosNativos({ onState: vi.fn(), onStats: vi.fn(), onInput: vi.fn() }, { obterListen: () => listen });
    }).not.toThrow();
    await Promise.resolve();
    expect(() => cancelar()).not.toThrow();
  });

  it('fora do Tauri (default em node) é no-op silencioso, com cancelamento inofensivo', () => {
    const onState = vi.fn();
    const cancelar = assinarEventosNativos({ onState });
    expect(() => cancelar()).not.toThrow();
    expect(onState).not.toHaveBeenCalled();
    expect(listenPadrao()).toBeNull();
  });

  it('payloads válidos chegam tipados; inválidos são ignorados sem erro', () => {
    const falso = listenFalso();
    const onState = vi.fn();
    const onStats = vi.fn();
    const onInput = vi.fn();
    assinarEventosNativos({ onState, onStats, onInput }, { obterListen: () => falso.listen });

    falso.disparar('render:state', ESTADO_VALIDO);
    falso.disparar('render:state', { mode: 'turbo', samples: 1, targetSamples: 2 });
    falso.disparar('render:state', { mode: 'refining', samples: Number.NaN, targetSamples: 2 });
    falso.disparar('render:state', null);
    falso.disparar('render:state', 'lixo');
    expect(onState).toHaveBeenCalledTimes(1);
    expect(onState).toHaveBeenCalledWith({ mode: 'refining', samples: 320, targetSamples: 1024 });

    falso.disparar('render:stats', STATS_VALIDOS);
    falso.disparar('render:stats', { ...STATS_VALIDOS, width: Number.NaN });
    falso.disparar('render:stats', { ...STATS_VALIDOS, fps: -1 });
    expect(onStats).toHaveBeenCalledTimes(1);

    falso.disparar('render:input', INPUT_VALIDO);
    falso.disparar('render:input', { ...INPUT_VALIDO, kind: 'clicar' });
    falso.disparar('render:input', { ...INPUT_VALIDO, x: '100' });
    expect(onInput).toHaveBeenCalledTimes(1);
  });
});

describe('listenPadrao — casca Tauri v2 sem pacote npm', () => {
  const restaurar: Array<() => void> = [];

  afterEach(() => {
    while (restaurar.length > 0) (restaurar.pop() as () => void)();
  });

  function simularInternals() {
    const callbacks = new Map<number, (msg: unknown) => void>();
    const chamadas: Array<[string, Record<string, unknown> | undefined]> = [];
    const internals = {
      transformCallback: (cb: (msg: unknown) => void) => {
        const id = callbacks.size + 1;
        callbacks.set(id, cb);
        return id;
      },
      invoke: (comando: string, args?: Record<string, unknown>) => {
        chamadas.push([comando, args]);
        return Promise.resolve(comando === 'plugin:event|listen' ? chamadas.length : undefined);
      },
    };
    const janela = globalThis as Record<string, unknown>;
    const anterior = janela.__TAURI_INTERNALS__;
    janela.__TAURI_INTERNALS__ = internals;
    restaurar.push(() => {
      janela.__TAURI_INTERNALS__ = anterior;
    });
    return { callbacks, chamadas };
  }

  it('usa plugin:event|listen/unlisten pelos internas e desembala o payload', async () => {
    const { callbacks, chamadas } = simularInternals();
    const onState = vi.fn();
    const cancelar = assinarEventosNativos({ onState });
    expect(chamadas.map(([comando]) => comando)).toEqual(['plugin:event|listen']);
    expect(chamadas[0]?.[1]).toEqual({ event: 'render:state', target: { kind: 'Any' }, handler: 1 });

    callbacks.get(1)?.({ event: 'render:state', id: 1, payload: ESTADO_VALIDO });
    expect(onState).toHaveBeenCalledWith({ mode: 'refining', samples: 320, targetSamples: 1024 });

    cancelar();
    // Duas voltas de microtarefa: `invoke` resolve a alça e o encadeamento da assinatura a entrega.
    await Promise.resolve();
    await Promise.resolve();
    expect(chamadas[1]).toEqual(['plugin:event|unlisten', { event: 'render:state', eventId: 1 }]);
  });

  it('prefere __TAURI__.event.listen (withGlobalTauri) quando existe', async () => {
    const escutas: Array<[string, (msg: unknown) => void]> = [];
    const janela = globalThis as Record<string, unknown>;
    const anterior = janela.__TAURI__;
    janela.__TAURI__ = {
      event: {
        listen: (evento: string, cb: (msg: unknown) => void) => {
          escutas.push([evento, cb]);
          return Promise.resolve(() => undefined);
        },
      },
    };
    restaurar.push(() => {
      janela.__TAURI__ = anterior;
    });
    const onInput = vi.fn();
    assinarEventosNativos({ onInput });
    expect(escutas.map(([evento]) => evento)).toEqual(['render:input']);
    escutas[0]?.[1]({ event: 'render:input', id: 9, payload: INPUT_VALIDO });
    expect(onInput).toHaveBeenCalledTimes(1);
  });
});

describe('validadores — forma exata do Rust (evento_mouse/RenderStateMsg/RenderStatsMsg)', () => {
  it('estado: aceita os três modos; recusa modo, contagens e tipos errados', () => {
    expect(validarEstado({ mode: 'interactive', samples: 0, targetSamples: 0 })).toEqual({
      mode: 'interactive',
      samples: 0,
      targetSamples: 0,
    });
    expect(validarEstado({ mode: 'converged', samples: 1024, targetSamples: 1024 })).not.toBeNull();
    expect(validarEstado({ mode: 'refining', samples: -1, targetSamples: 8 })).toBeNull();
    expect(validarEstado({ mode: 'refining', samples: 4 })).toBeNull();
    expect(validarEstado(42)).toBeNull();
  });

  it('stats: gpuMs aceita null e número; recusa não-finitos e negativos', () => {
    expect(validarStats(STATS_VALIDOS)).toEqual({ ...STATS_VALIDOS, gpuMs: null });
    expect(validarStats({ ...STATS_VALIDOS, gpuMs: 8.5, level: 'alto', economy: 2 })).toEqual({
      ...STATS_VALIDOS,
      gpuMs: 8.5,
      level: 'alto',
      economy: 2,
    });
    expect(validarStats({ ...STATS_VALIDOS, level: 'invalido' })).toBeNull();
    expect(validarStats({ ...STATS_VALIDOS, economy: 4 })).toBeNull();
    expect(validarStats({ ...STATS_VALIDOS, economy: -1 })).toBeNull();
    expect(validarStats({ ...STATS_VALIDOS, renderScale: Number.POSITIVE_INFINITY })).toBeNull();
    expect(validarStats({ ...STATS_VALIDOS, frameMs: -0.5 })).toBeNull();
    expect(validarStats({ ...STATS_VALIDOS, gpuMs: 'lento' })).toBeNull();
  });

  it('input: aceita os seis kinds do Rust; normaliza flags e deltas ausentes', () => {
    const semFlags = { kind: 'move', x: 1, y: 2, button: null, buttons: 0 } as const;
    expect(validarInput(semFlags)).toEqual({
      kind: 'move',
      x: 1,
      y: 2,
      button: null,
      buttons: 0,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
      deltaX: 0,
      deltaY: 0,
      t: 0,
    });
    expect(validarInput(input({ kind: 'enter', button: null }))).not.toBeNull();
    expect(validarInput(input({ kind: 'leave', button: null }))).not.toBeNull();
    expect(validarInput(input({ buttons: Number.NaN }))).toBeNull();
    expect(validarInput(input({ y: Number.NaN }))).toBeNull();
    expect(validarInput(undefined)).toBeNull();
  });
});

describe('conversão render:input → eventos do controlador (coordenadas da área)', () => {
  const AREA = { x: 246, y: 40, width: 354, height: 362 };

  it('down soma o retângulo atual (100+246, 20+40) e leva os modificadores', () => {
    const ponteiro = inputParaPonteiro(input({ ctrl: true }), AREA);
    expect(ponteiro).not.toBeNull();
    expect(ponteiro?.clientX).toBe(346);
    expect(ponteiro?.clientY).toBe(60);
    expect(ponteiro?.button).toBe(0);
    expect(ponteiro?.ctrlKey).toBe(true);
    expect(ponteiro?.altKey).toBe(false);
  });

  it('move sem botão vira button -1 (nenhum botão novo pressionado)', () => {
    const ponteiro = inputParaPonteiro(input({ kind: 'move', x: 0, y: 0, button: null, buttons: 1 }), AREA);
    expect(ponteiro).toEqual(expect.objectContaining({ button: -1, clientX: 246, clientY: 40 }));
  });

  it('wheel vira EventoRoda com o deltaY do contrato (mesma transladação)', () => {
    const roda = inputParaRoda(input({ kind: 'wheel', x: 10, y: 20, button: null, deltaY: 100 }), AREA);
    expect(roda).toEqual({ deltaY: 100, clientX: 256, clientY: 60 });
    expect(inputParaRoda(input(), AREA)).toBeNull();
    expect(inputParaPonteiro(input({ kind: 'wheel', button: null }), AREA)).toBeNull();
  });
});

describe('repassarInputParaEntrada — down/move/up/wheel no controlador', () => {
  const AREA = { x: 12, y: 140, width: 900, height: 520 };

  function entradaFalsa(): DonoEntradaNativa & { registros: string[] } {
    const registros: string[] = [];
    const registrar = (nome: string) => (evento: EventoPonteiro | EventoRoda | undefined) => {
      registros.push(`${nome}:${JSON.stringify(evento ?? null)}`);
    };
    return {
      registros,
      aoPonteiroDown: registrar('down') as (e: EventoPonteiro) => void,
      aoPonteiroMove: registrar('move') as (e: EventoPonteiro) => void,
      aoPonteiroUp: registrar('up') as (e?: EventoPonteiro) => void,
      aoRoda: registrar('roda') as (e: EventoRoda) => void,
    };
  }

  it.each([
    ['down', 100, 50, 112, 190],
    ['move', 160, 55, 172, 195],
    ['up', 160, 55, 172, 195],
  ] as const)('%s vira o handler de ponteiro com client (%i,%i) → (%i,%i)', (kind, x, y, cx, cy) => {
    const entrada = entradaFalsa();
    expect(repassarInputParaEntrada(entrada, input({ kind, x, y }), AREA)).toBe(true);
    expect(entrada.registros).toHaveLength(1);
    expect(entrada.registros[0]?.startsWith(`${kind}:`)).toBe(true);
    expect(entrada.registros[0]).toContain(`"clientX":${cx}`);
    expect(entrada.registros[0]).toContain(`"clientY":${cy}`);
  });

  it('wheel chega a aoRoda com o deltaY da roda do X (100 px por clique)', () => {
    const entrada = entradaFalsa();
    const ok = repassarInputParaEntrada(entrada, input({ kind: 'wheel', x: 300, y: 200, button: null, deltaY: -100 }), AREA);
    expect(ok).toBe(true);
    expect(entrada.registros).toEqual(['roda:{"deltaY":-100,"clientX":312,"clientY":340}']);
  });

  it('enter/leave não têm handler: nada é chamado', () => {
    const entrada = entradaFalsa();
    expect(repassarInputParaEntrada(entrada, input({ kind: 'enter', button: null }), AREA)).toBe(false);
    expect(repassarInputParaEntrada(entrada, input({ kind: 'leave', button: null }), AREA)).toBe(false);
    expect(entrada.registros).toEqual([]);
  });
});
