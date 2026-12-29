/**
 * Eventos da prévia nativa na web (r09 — interface ligada aos eventos da prévia nativa).
 *
 * O app desktop (feature `render-nativo`) emite três eventos Tauri, formatados em
 * `desktop/src-tauri/src/render_nativo/mod.rs` e `x11.rs`:
 * - `render:state` — `{ mode, samples, targetSamples }` (ciclo do acumulado);
 * - `render:stats` — `{ fps, frameMs, gpuMs, renderScale, width, height, level?, economy? }` (medidas por tique);
 * - `render:input` — ponteiro em px CSS **relativos à área da imagem** (a janela filha X cobre o
 *   retângulo reservado e o Rust já divide pela escala): `{ kind, x, y, button, buttons, shift,
 *   ctrl, alt, meta, deltaX, deltaY, t }`, com `kind` em `down|move|up|wheel|enter|leave`.
 *
 * Fora do Tauri (navegador, testes em `node`) a assinatura é no-op silencioso. A ficha pedia
 * `listen` de `@tauri-apps/api/event`, que não é dependência deste repositório; segue-se a mesma
 * convenção canônica de `../viewport/enviarViewportRect.ts` e `editor/biblioteca/portaTauri.ts`:
 * o `listen` global (`__TAURI__.event.listen`, com `withGlobalTauri`) ou, na falta dele, o plugin
 * `event` do Tauri v2 via `__TAURI_INTERNALS__.transformCallback` + `plugin:event|listen|unlisten`.
 *
 * Payload inválido é **ignorado sem erro** (validação leve): a interface simplesmente não vê o
 * evento. `repassarInputParaEntrada` converte o payload no objeto que os handlers existentes de
 * `EntradaCamera` (`render/camera/input.ts`) já aceitam — nenhuma lógica de órbita/pan/zoom é
 * duplicada. Como o payload chega relativo à área e o controlador trabalha em coordenadas da
 * janela (e subtrai o retângulo do alvo montado), a conversão soma o retângulo atual: o resultado
 * que entra na matemática da câmera é exatamente o que a ficha pede — relativo à área.
 */

import type { AreaRect } from '../viewport/useViewportRect.ts';
import type { EventoPonteiro, EventoRoda } from '../camera/eventos.ts';

/** Nomes canônicos dos eventos emitidos pelo host (`ativo.rs` troca `.` por `:`). */
export const EVENTO_STATE = 'render:state';
export const EVENTO_STATS = 'render:stats';
export const EVENTO_INPUT = 'render:input';

/** Ciclo de vida do acumulado (`nativo.rs::RenderMode`). */
export type ModoRenderNativo = 'interactive' | 'refining' | 'converged';

/** `render:state` validado. */
export interface EstadoRenderNativo {
  mode: ModoRenderNativo;
  samples: number;
  targetSamples: number;
}

/** Nível efetivo da máquina emitido em `render:stats` (`NivelQualidade`, FP-29). */
export type NivelRenderNativo = 'basico' | 'medio' | 'alto' | 'referencia';

/** `render:stats` validado (`gpuMs` é `null` quando o backend não tem cronômetro de GPU). */
export interface StatsRenderNativo {
  fps: number;
  frameMs: number;
  gpuMs: number | null;
  renderScale: number;
  width: number;
  height: number;
  level?: NivelRenderNativo;
  economy?: number;
}

/** `render:input` validado — `evento_mouse` de `mod.rs`, coordenadas relativas à área. */
export interface InputRenderNativo {
  kind: 'down' | 'move' | 'up' | 'wheel' | 'enter' | 'leave';
  x: number;
  y: number;
  button: number | null;
  buttons: number;
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
  meta: boolean;
  deltaX: number;
  deltaY: number;
  t: number;
}

/** O que o `assinarEventosNativos` entrega a quem escuta (payloads já validados). */
export interface OuvintesEventosNativos {
  onState?: (estado: EstadoRenderNativo) => void;
  onStats?: (stats: StatsRenderNativo) => void;
  onInput?: (input: InputRenderNativo) => void;
}

/** `listen` mínimo: devolve a promessa do cancelamento do ouvinte. */
export type ListenNativo = (evento: string, ouvinte: (payload: unknown) => void) => Promise<() => void>;

/** Assinatura dos três eventos; devolve o cancelamento (idempotente, nunca lança). */
export type AssinarEventosNativos = (ouvintes: OuvintesEventosNativos) => () => void;

export interface DependenciasEventosNativos {
  /** Fábrica do `listen` do webview; `null` fora do Tauri. Injetável em teste. */
  obterListen?: () => ListenNativo | null;
}

type InvokeFn = (comando: string, args?: Record<string, unknown>) => Promise<unknown>;

interface GlobaisTauri {
  __TAURI__?: { event?: { listen?: (evento: string, cb: (msg: unknown) => void) => Promise<() => void> } };
  __TAURI_INTERNALS__?: {
    invoke?: InvokeFn;
    transformCallback?: (cb: (msg: unknown) => void, once?: boolean) => number;
  };
}

/** O `invoke`/`transformCallback` do webview (mesma detecção de `enviarViewportRect.ts`). */
function internalsTauri(): { invoke: InvokeFn; transformar: (cb: (msg: unknown) => void) => number } | null {
  const internals = (globalThis as GlobaisTauri).__TAURI_INTERNALS__;
  if (typeof internals?.invoke !== 'function' || typeof internals.transformCallback !== 'function') return null;
  return {
    invoke: internals.invoke,
    transformar: (cb) => (internals.transformCallback as (c: (m: unknown) => void, o?: boolean) => number)(cb, false),
  };
}

/** O Tauri v2 entrega `{ event, id, payload }` ao callback; aceita o payload cru também. */
function extrairPayload(msg: unknown): unknown {
  if (msg && typeof msg === 'object' && 'payload' in msg) return (msg as { payload: unknown }).payload;
  return msg;
}

/**
 * `listen` do webview: o global (`__TAURI__.event`, mesma API de `@tauri-apps/api/event`) ou o
 * plugin `event` v2 pelos internas. `null` fora do Tauri — é o no-op pedido pela ficha.
 */
export function listenPadrao(): ListenNativo | null {
  const escutaGlobal = (globalThis as GlobaisTauri).__TAURI__?.event?.listen;
  if (typeof escutaGlobal === 'function') {
    return (evento, ouvinte) =>
      escutaGlobal(evento, (msg) => ouvinte(extrairPayload(msg))).then((cancelar) => () => cancelar());
  }
  const internals = internalsTauri();
  if (!internals) return null;
  return (evento, ouvinte) => {
    const handler = internals.transformar((msg) => ouvinte(extrairPayload(msg)));
    return internals
      .invoke('plugin:event|listen', { event: evento, target: { kind: 'Any' }, handler })
      .then((eventId) => () => {
        // Janela fechando: o unlisten pode falhar — não há nada a tratar na interface.
        internals.invoke('plugin:event|unlisten', { event: evento, eventId }).catch(() => undefined);
      });
  };
}

function numeroFinito(valor: unknown): valor is number {
  return typeof valor === 'number' && Number.isFinite(valor);
}

function naoNegativo(valor: unknown): valor is number {
  return numeroFinito(valor) && valor >= 0;
}

/** Valida `render:state` (forma de `RenderStateMsg::event`); `null` = payload inválido. */
export function validarEstado(payload: unknown): EstadoRenderNativo | null {
  if (!payload || typeof payload !== 'object') return null;
  const p = payload as Record<string, unknown>;
  if (p.mode !== 'interactive' && p.mode !== 'refining' && p.mode !== 'converged') return null;
  if (!naoNegativo(p.samples) || !naoNegativo(p.targetSamples)) return null;
  return { mode: p.mode, samples: Math.trunc(p.samples), targetSamples: Math.trunc(p.targetSamples) };
}

/** Valida `render:stats` (forma de `RenderStatsMsg::event`); `null` = payload inválido. */
export function validarStats(payload: unknown): StatsRenderNativo | null {
  if (!payload || typeof payload !== 'object') return null;
  const p = payload as Record<string, unknown>;
  if (!naoNegativo(p.fps) || !naoNegativo(p.frameMs) || !naoNegativo(p.renderScale)) return null;
  if (!naoNegativo(p.width) || !naoNegativo(p.height)) return null;
  let gpuMs: number | null = null;
  if (p.gpuMs !== null && p.gpuMs !== undefined) {
    if (!naoNegativo(p.gpuMs)) return null;
    gpuMs = p.gpuMs;
  }
  let level: NivelRenderNativo | undefined;
  if (p.level !== null && p.level !== undefined) {
    if (p.level !== 'basico' && p.level !== 'medio' && p.level !== 'alto' && p.level !== 'referencia') return null;
    level = p.level;
  }
  let economy: number | undefined;
  if (p.economy !== null && p.economy !== undefined) {
    if (!naoNegativo(p.economy) || !Number.isInteger(p.economy) || p.economy > 3) return null;
    economy = p.economy;
  }
  const out: StatsRenderNativo = {
    fps: p.fps,
    frameMs: p.frameMs,
    gpuMs,
    renderScale: p.renderScale,
    width: Math.trunc(p.width),
    height: Math.trunc(p.height),
  };
  if (level !== undefined) out.level = level;
  if (economy !== undefined) out.economy = economy;
  return out;
}

const TIPOS_INPUT: readonly InputRenderNativo['kind'][] = ['down', 'move', 'up', 'wheel', 'enter', 'leave'];

/** Valida `render:input` (forma de `evento_mouse`); `null` = payload inválido. */
export function validarInput(payload: unknown): InputRenderNativo | null {
  if (!payload || typeof payload !== 'object') return null;
  const p = payload as Record<string, unknown>;
  if (!TIPOS_INPUT.includes(p.kind as InputRenderNativo['kind'])) return null;
  if (!numeroFinito(p.x) || !numeroFinito(p.y) || !naoNegativo(p.buttons)) return null;
  const button = typeof p.button === 'number' && Number.isFinite(p.button) ? p.button : null;
  const flag = (v: unknown): boolean => v === true;
  return {
    kind: p.kind as InputRenderNativo['kind'],
    x: p.x,
    y: p.y,
    button,
    buttons: p.buttons,
    shift: flag(p.shift),
    ctrl: flag(p.ctrl),
    alt: flag(p.alt),
    meta: flag(p.meta),
    deltaX: numeroFinito(p.deltaX) ? p.deltaX : 0,
    deltaY: numeroFinito(p.deltaY) ? p.deltaY : 0,
    t: naoNegativo(p.t) ? p.t : 0,
  };
}

/**
 * Assina `render:state`/`render:stats`/`render:input` dentro do Tauri (no-op fora). Payloads
 * inválidos são descartados pela validação leve, sem chamadas e sem erro. O cancelamento vale
 * também para assinaturas que ainda prometem resolver (desmonte rápido).
 */
export function assinarEventosNativos(
  ouvintes: OuvintesEventosNativos,
  deps: DependenciasEventosNativos = {},
): () => void {
  const obterListen = deps.obterListen ?? listenPadrao;
  let listen: ListenNativo | null = null;
  try {
    listen = obterListen();
  } catch {
    listen = null;
  }
  if (!listen) return () => undefined;

  let parado = false;
  const cancelamentos: (() => void)[] = [];
  const assinar = (evento: string, onPayload: (payload: unknown) => void): void => {
    let promessa: Promise<() => void>;
    try {
      promessa = Promise.resolve(listen!(evento, (payload) => {
        if (parado) return;
        onPayload(payload);
      }));
    } catch {
      return;
    }
    promessa
      .then((cancelar) => {
        if (parado) {
          try {
            cancelar();
          } catch {
            /* host sem o evento: nada a fazer */
          }
          return;
        }
        cancelamentos.push(cancelar);
      })
      .catch(() => undefined);
  };

  if (ouvintes.onState) {
    assinar(EVENTO_STATE, (payload) => {
      const validado = validarEstado(payload);
      if (validado) ouvintes.onState?.(validado);
    });
  }
  if (ouvintes.onStats) {
    assinar(EVENTO_STATS, (payload) => {
      const validado = validarStats(payload);
      if (validado) ouvintes.onStats?.(validado);
    });
  }
  if (ouvintes.onInput) {
    assinar(EVENTO_INPUT, (payload) => {
      const validado = validarInput(payload);
      if (validado) ouvintes.onInput?.(validado);
    });
  }

  return () => {
    if (parado) return;
    parado = true;
    for (const cancelar of cancelamentos.splice(0)) {
      try {
        cancelar();
      } catch {
        /* um unlisten que falha não impede os demais */
      }
    }
  };
}

/** Subset de `EntradaCamera` que o relay usa (os handlers já existem em `camera/input.ts`). */
export interface DonoEntradaNativa {
  aoPonteiroDown(evento: EventoPonteiro): void;
  aoPonteiroMove(evento: EventoPonteiro): void;
  aoPonteiroUp(evento?: EventoPonteiro): void;
  aoRoda(evento: EventoRoda): void;
}

/** `down`/`move`/`up` → `EventoPonteiro` em coordenadas da janela (o controlador subtrai o retângulo montado). */
export function inputParaPonteiro(input: InputRenderNativo, area: AreaRect): EventoPonteiro | null {
  if (input.kind !== 'down' && input.kind !== 'move' && input.kind !== 'up') return null;
  return {
    button: input.button ?? -1,
    clientX: input.x + area.x,
    clientY: input.y + area.y,
    shiftKey: input.shift,
    ctrlKey: input.ctrl,
    altKey: input.alt,
    metaKey: input.meta,
  };
}

/** `wheel` → `EventoRoda` nas mesmas coordenadas; outros `kind` → `null`. */
export function inputParaRoda(input: InputRenderNativo, area: AreaRect): EventoRoda | null {
  if (input.kind !== 'wheel') return null;
  return {
    deltaY: input.deltaY,
    clientX: input.x + area.x,
    clientY: input.y + area.y,
  };
}

/**
 * Repassa um `render:input` validado ao controlador de câmera pelos handlers existentes.
 * `enter`/`leave` não têm correspondente no controlador (o arrasto fecha pelo `up`, que o X entrega
 * com o grab passivo do botão) — devolve `false` sem tocar em nada; `true` = encaminhado.
 */
export function repassarInputParaEntrada(entrada: DonoEntradaNativa, input: InputRenderNativo, area: AreaRect): boolean {
  if (input.kind === 'wheel') {
    const roda = inputParaRoda(input, area);
    if (roda) entrada.aoRoda(roda);
    return roda !== null;
  }
  const ponteiro = inputParaPonteiro(input, area);
  if (!ponteiro) return false;
  if (input.kind === 'down') entrada.aoPonteiroDown(ponteiro);
  else if (input.kind === 'move') entrada.aoPonteiroMove(ponteiro);
  else entrada.aoPonteiroUp(ponteiro);
  return true;
}
