/** Canal assíncrono que converte eventos SSE do Tauri (`ia:stream`) em `AsyncIterable<string>`. */

import type { EventoStreamTauri, PortaTauriIa } from './portaTauri.ts';

export type InicioStream =
  | { readonly tipo: 'ok' }
  | { readonly tipo: 'http_error'; readonly status: number; readonly message: string }
  | { readonly tipo: 'error'; readonly message: string };

export interface StreamCanal {
  readonly linhas: AsyncIterable<string>;
  readonly esperarInicio: Promise<InicioStream>;
  fechar(): void;
}

export function abrirCanalStream(
  porta: PortaTauriIa,
  streamId: string,
  signal: AbortSignal,
): Promise<StreamCanal> {
  const fila: string[] = [];
  let acordarLinha: (() => void) | null = null;
  let encerrado = false;
  let inicioResolvido = false;
  let resolverInicio!: (res: InicioStream) => void;
  const esperarInicio = new Promise<InicioStream>((r) => {
    resolverInicio = r;
  });

  const empurrar = (ev: EventoStreamTauri): void => {
    if (ev.streamId !== streamId || encerrado) return;
    if (ev.kind === 'line') {
      if (!inicioResolvido) {
        inicioResolvido = true;
        resolverInicio({ tipo: 'ok' });
      }
      fila.push(ev.line);
      acordarLinha?.();
      acordarLinha = null;
      return;
    }
    encerrado = true;
    if (!inicioResolvido) {
      inicioResolvido = true;
      if (ev.kind === 'http_error') resolverInicio({ tipo: 'http_error', status: ev.status, message: ev.message });
      else if (ev.kind === 'error') resolverInicio({ tipo: 'error', message: ev.message });
      else resolverInicio({ tipo: 'ok' });
    }
    acordarLinha?.();
    acordarLinha = null;
  };

  let unlisten: (() => void) | null = null;
  const aoAbortar = (): void => {
    encerrado = true;
    if (!inicioResolvido) {
      inicioResolvido = true;
      resolverInicio({ tipo: 'ok' });
    }
    acordarLinha?.();
    acordarLinha = null;
  };
  signal.addEventListener('abort', aoAbortar, { once: true });

  return porta.ouvirStream(empurrar).then((off) => {
    unlisten = off;
    const fechar = (): void => {
      encerrado = true;
      signal.removeEventListener('abort', aoAbortar);
      unlisten?.();
      unlisten = null;
      acordarLinha?.();
      acordarLinha = null;
    };
    const linhas: AsyncIterable<string> = {
      async *[Symbol.asyncIterator]() {
        try {
          while (!signal.aborted) {
            if (fila.length > 0) {
              const linha = fila.shift();
              if (linha !== undefined) yield linha;
              continue;
            }
            if (encerrado) break;
            await new Promise<void>((r) => {
              acordarLinha = r;
            });
          }
        } finally {
          fechar();
        }
      },
    };
    return { linhas, esperarInicio, fechar };
  });
}
