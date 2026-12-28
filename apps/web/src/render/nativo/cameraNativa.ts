/**
 * Canal nativo direto de câmera (Bloco A): envia a pose mais recente direto para a memória
 * compartilhada do host embutido via `invoke('render_camera_nativa', { camera, rev })`, sem
 * passar pelo WebSocket nem esperar o agrupador de 16 ms.
 *
 * Fora do Tauri, no Windows/macOS (stub) ou se o comando falhar/devolver `false`, a função
 * cai automaticamente no envio WebSocket existente (`camera.update`).
 */

import type { RenderCamera } from '@hestia/plugin-api';

type Invoke = (comando: string, args?: Record<string, unknown>) => Promise<unknown>;

interface JanelaTauri {
  __TAURI__?: { core?: { invoke?: Invoke } };
  __TAURI_INTERNALS__?: { invoke?: Invoke };
}

export const COMANDO_CAMERA_NATIVA = 'render_camera_nativa';

let estadoCache: 'desconhecido' | 'ativo' | 'indisponivel' = 'desconhecido';
let envioEmVoo = false;
let pendente: { camera: RenderCamera; rev: number } | null = null;

function obterInvokePadrao(): Invoke | null {
  const janela = globalThis as JanelaTauri;
  const invoke = janela.__TAURI__?.core?.invoke ?? janela.__TAURI_INTERNALS__?.invoke;
  return typeof invoke === 'function' ? invoke : null;
}

/** Reinicia o cache de disponibilidade (ex.: ao abrir nova sessão ou em testes). */
export function reiniciarCameraNativa(): void {
  estadoCache = 'desconhecido';
  envioEmVoo = false;
  pendente = null;
}

/** `true` quando já sabemos que o canal nativo direto está ativo nesta sessão. */
export function cameraNativaAtiva(): boolean {
  return estadoCache === 'ativo';
}

/**
 * Tenta enviar a pose pelo canal nativo direto (*latest-wins*, sem fila).
 * Devolve `true` se o comando foi disparado/aceito no caminho nativo; `false` para usar WS.
 */
export function tentarEnviarCameraNativa(
  camera: RenderCamera,
  rev: number,
  aoFallback: () => void,
  obterInvoke: () => Invoke | null = obterInvokePadrao,
): boolean {
  if (estadoCache === 'indisponivel') return false;
  const invoke = obterInvoke();
  if (!invoke) {
    estadoCache = 'indisponivel';
    return false;
  }
  if (envioEmVoo) {
    // Nunca enfileira poses velhas: substitui a pendente pela mais recente.
    pendente = { camera, rev };
    return estadoCache === 'ativo';
  }
  const estavaAtivo = estadoCache === 'ativo';
  const despachar = (cam: RenderCamera, r: number, avisarFallback: boolean): void => {
    envioEmVoo = true;
    void invoke(COMANDO_CAMERA_NATIVA, { camera: cam, rev: r }).then(
      (ok) => {
        envioEmVoo = false;
        if (ok === true) {
          estadoCache = 'ativo';
          const prox = pendente;
          pendente = null;
          if (prox) despachar(prox.camera, prox.rev, true);
          return;
        }
        estadoCache = 'indisponivel';
        pendente = null;
        if (avisarFallback) aoFallback();
      },
      () => {
        envioEmVoo = false;
        estadoCache = 'indisponivel';
        pendente = null;
        if (avisarFallback) aoFallback();
      },
    );
  };
  despachar(camera, rev, estavaAtivo);
  return estavaAtivo;
}
