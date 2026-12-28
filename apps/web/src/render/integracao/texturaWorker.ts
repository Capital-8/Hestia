/* eslint-disable max-lines -- módulo dual servidor/cliente do pool de workers de textura (como cenaWorker.ts). */
/**
 * Pool de Web Workers para preparação de texturas fora da thread principal (0.3.0).
 *
 * Este módulo serve aos dois lados (como `cenaWorker.ts`): na thread principal, `PoolTexturas` distribui os pedidos
 * em paralelo com prioridade, transfere `ArrayBuffer` sem cópia (`Transferable`), cancela limpo por `AbortSignal` e faz
 * fallback automático se um worker cair no meio do voo. Dentro do worker, `instalarServidorTextura` realiza:
 * - geração de texturas procedurais (`comp_*`, `proc:*`) e fetch/decodificação de `basica:*` (WebP via
 *   `createImageBitmap` + `OffscreenCanvas`, suportado no WebKitGTK 4.1 sem `ImageDecoder`);
 * - codificação PNG determinística (`codificarPngRgba`);
 * - cálculo ÚNICO do hash `blake3Hex`;
 * - codificação base64 (`bytesToBase64`, usa `toBase64` nativo quando disponível).
 *
 * Bytes entregues ao motor são bit a bit idênticos ao caminho síncrono.
 */

import { bytesToBase64 } from '@hestia/model';
import { blake3Hex } from '@hestia/plugin-api';
import { gerarPngProcedural, type CodigoFalhaProcedural } from './proceduraisParaPng.ts';

export interface WorkerTexturaLike {
  postMessage(mensagem: unknown, transferencia?: Transferable[]): void;
  terminate(): void;
  onmessage: ((evento: { data: unknown }) => void) | null;
  onerror: ((evento: unknown) => void) | null;
}

export type PedidoTexturaWorker =
  | { id: number; tipo: 'procedural'; receita: string; baseUrl: string; incluirBase64: boolean; incluirBytes: boolean }
  | { id: number; tipo: 'bytes'; bytes: ArrayBuffer; incluirBase64: boolean; incluirBytes: boolean }
  | { id: number; tipo: 'fetch'; url: string; limiteBytes: number; timeoutMs: number; incluirBase64: boolean; incluirBytes: boolean };

export interface CancelamentoTexturaWorker {
  id: number;
  tipo: 'cancelar';
}

export type MensagemTextura = PedidoTexturaWorker | CancelamentoTexturaWorker;

export type RespostaTexturaWorker =
  | {
      id: number;
      erro: null;
      ok: true;
      bytes?: ArrayBuffer;
      blake3: string;
      base64: string;
      largura?: number;
      altura?: number;
      etag?: string | null;
    }
  | {
      id: number;
      erro: null;
      ok: false;
      codigo: CodigoFalhaProcedural | 'http_erro' | 'acima_do_limite' | 'download_falhou';
      detalhe: string;
    }
  | {
      id: number;
      erro: string;
    };

export type ResultadoTexturaWorker =
  | { ok: true; bytes: Uint8Array; blake3: string; base64: string; largura?: number; altura?: number; etag?: string | null }
  | { ok: false; codigo: CodigoFalhaProcedural | 'http_erro' | 'acima_do_limite' | 'download_falhou'; detalhe: string };

export interface EscopoServidorTextura {
  postMessage(mensagem: unknown, transferencia?: Transferable[]): void;
  onmessage: ((evento: { data: unknown }) => void) | null;
}

function abortError(): Error {
  const err = new Error('preparação de textura cancelada');
  err.name = 'AbortError';
  return err;
}

function paraBufferExclusivo(bytes: Uint8Array): ArrayBuffer {
  if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength && bytes.buffer instanceof ArrayBuffer) {
    return bytes.buffer;
  }
  const copia = new Uint8Array(bytes.byteLength);
  copia.set(bytes);
  return copia.buffer;
}

async function executarProceduralNoServidor(
  receita: string,
  baseUrl: string,
  incluirBase64: boolean,
  incluirBytes = true,
): Promise<{ resposta: RespostaTexturaWorker; transfer: Transferable[] }> {
  const decodificarWebp =
    receita.startsWith('basica:') && typeof fetch === 'function'
      ? async (rec: string) => {
          const id = rec.slice('basica:'.length);
          if (!id) return null;
          const uri = `${baseUrl.replace(/\/+$/, '')}/texturas-basicas/${id}.webp`;
          const resp = await fetch(uri);
          if (!resp.ok) return null;
          const bytes = new Uint8Array(await resp.arrayBuffer());
          const g = globalThis as unknown as {
            ImageDecoder?: new (init: { data: BufferSource; type: string }) => {
              tracks: { ready: Promise<void> };
              decode(o?: { frameIndex?: number }): Promise<{
                image: {
                  displayWidth: number;
                  displayHeight: number;
                  codedWidth: number;
                  codedHeight: number;
                  copyTo(d: BufferSource, o?: { format?: string }): Promise<Array<{ offset: number; stride: number }> | undefined>;
                  close(): void;
                };
              }>;
              close(): void;
            };
          };
          if (typeof g.ImageDecoder === 'function') {
            const dec = new g.ImageDecoder({ data: bytes, type: 'image/webp' });
            try {
              await dec.tracks.ready;
              const { image } = await dec.decode({ frameIndex: 0 });
              try {
                const largura = image.displayWidth || image.codedWidth;
                const altura = image.displayHeight || image.codedHeight;
                if (!largura || !altura) return null;
                const rgba = new Uint8Array(largura * altura * 4);
                const planos = await image.copyTo(rgba, { format: 'RGBA' });
                const passo = planos?.[0]?.stride ?? largura * 4;
                const desloc = planos?.[0]?.offset ?? 0;
                if (passo === largura * 4 && desloc === 0) return { largura, altura, rgba };
                const compacto = new Uint8Array(largura * altura * 4);
                for (let y = 0; y < altura; y++) {
                  compacto.set(rgba.subarray(desloc + y * passo, desloc + y * passo + largura * 4), y * largura * 4);
                }
                return { largura, altura, rgba: compacto };
              } finally {
                image.close();
              }
            } finally {
              dec.close();
            }
          }
          if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') return null;
          const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }), {
            premultiplyAlpha: 'none',
            colorSpaceConversion: 'none',
          });
          try {
            const canvas = new OffscreenCanvas(bmp.width, bmp.height);
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (!ctx) return null;
            ctx.drawImage(bmp, 0, 0);
            const img = ctx.getImageData(0, 0, bmp.width, bmp.height);
            return {
              largura: bmp.width,
              altura: bmp.height,
              rgba: new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength),
            };
          } finally {
            bmp.close();
          }
        }
      : undefined;

  const gerada = await gerarPngProcedural(receita, decodificarWebp ? { decodificarWebp } : {});
  if (!gerada.ok) {
    return {
      resposta: { id: 0, erro: null, ok: false, codigo: gerada.codigo, detalhe: gerada.detalhe },
      transfer: [],
    };
  }
  const blake3 = blake3Hex(gerada.bytes);
  const base64 = incluirBase64 ? bytesToBase64(gerada.bytes) : '';
  if (!incluirBytes) {
    return {
      resposta: {
        id: 0,
        erro: null,
        ok: true,
        blake3,
        base64,
        largura: gerada.largura,
        altura: gerada.altura,
      },
      transfer: [],
    };
  }
  const buf = paraBufferExclusivo(gerada.bytes);
  return {
    resposta: {
      id: 0,
      erro: null,
      ok: true,
      bytes: buf,
      blake3,
      base64,
      largura: gerada.largura,
      altura: gerada.altura,
    },
    transfer: [buf],
  };
}

function executarBytesNoServidor(
  buf: ArrayBuffer,
  incluirBase64: boolean,
  incluirBytes = true,
): { resposta: RespostaTexturaWorker; transfer: Transferable[] } {
  const bytes = new Uint8Array(buf);
  const blake3 = blake3Hex(bytes);
  const base64 = incluirBase64 ? bytesToBase64(bytes) : '';
  if (!incluirBytes) {
    return {
      resposta: { id: 0, erro: null, ok: true, blake3, base64 },
      transfer: [],
    };
  }
  return {
    resposta: { id: 0, erro: null, ok: true, bytes: buf, blake3, base64 },
    transfer: [buf],
  };
}

async function executarFetchNoServidor(
  url: string,
  limiteBytes: number,
  timeoutMs: number,
  incluirBase64: boolean,
  signal: AbortSignal,
  incluirBytes = true,
): Promise<{ resposta: RespostaTexturaWorker; transfer: Transferable[] }> {
  const controle = new AbortController();
  const aoAbortar = () => controle.abort();
  signal.addEventListener('abort', aoAbortar, { once: true });
  const timer = setTimeout(() => controle.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { signal: controle.signal });
    if (!resp.ok) {
      return {
        resposta: { id: 0, erro: null, ok: false, codigo: 'http_erro', detalhe: `HTTP ${resp.status} ao buscar ${url}` },
        transfer: [],
      };
    }
    const declarado = Number(resp.headers?.get?.('content-length') ?? Number.NaN);
    if (Number.isFinite(declarado) && declarado > limiteBytes) {
      return {
        resposta: { id: 0, erro: null, ok: false, codigo: 'acima_do_limite', detalhe: `${declarado} bytes acima do limite de ${limiteBytes}` },
        transfer: [],
      };
    }
    const buf = await resp.arrayBuffer();
    if (buf.byteLength > limiteBytes) {
      return {
        resposta: { id: 0, erro: null, ok: false, codigo: 'acima_do_limite', detalhe: `${buf.byteLength} bytes acima do limite de ${limiteBytes}` },
        transfer: [],
      };
    }
    const bytes = new Uint8Array(buf);
    const blake3 = blake3Hex(bytes);
    const base64 = incluirBase64 ? bytesToBase64(bytes) : '';
    const etag = resp.headers?.get?.('etag') ?? null;
    if (!incluirBytes) {
      return {
        resposta: { id: 0, erro: null, ok: true, blake3, base64, etag },
        transfer: [],
      };
    }
    return {
      resposta: { id: 0, erro: null, ok: true, bytes: buf, blake3, base64, etag },
      transfer: [buf],
    };
  } catch (e) {
    return {
      resposta: { id: 0, erro: null, ok: false, codigo: 'download_falhou', detalhe: e instanceof Error ? e.message : String(e) },
      transfer: [],
    };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', aoAbortar);
  }
}

/** Instala o servidor de texturas dentro de um Web Worker (ou escopo simulado em teste). */
export function instalarServidorTextura(escopo: EscopoServidorTextura): () => void {
  const cancelados = new Set<number>();
  const controladores = new Map<number, AbortController>();

  const atender = async (msg: PedidoTexturaWorker): Promise<void> => {
    if (cancelados.has(msg.id)) {
      cancelados.delete(msg.id);
      return;
    }
    const ac = new AbortController();
    controladores.set(msg.id, ac);
    try {
      let resultado: { resposta: RespostaTexturaWorker; transfer: Transferable[] };
      if (msg.tipo === 'procedural') {
        resultado = await executarProceduralNoServidor(msg.receita, msg.baseUrl, msg.incluirBase64, msg.incluirBytes);
      } else if (msg.tipo === 'bytes') {
        resultado = executarBytesNoServidor(msg.bytes, msg.incluirBase64, msg.incluirBytes);
      } else {
        resultado = await executarFetchNoServidor(msg.url, msg.limiteBytes, msg.timeoutMs, msg.incluirBase64, ac.signal, msg.incluirBytes);
      }
      if (cancelados.has(msg.id)) {
        cancelados.delete(msg.id);
        return;
      }
      resultado.resposta.id = msg.id;
      escopo.postMessage(resultado.resposta, resultado.transfer);
    } catch (e) {
      if (!cancelados.has(msg.id)) {
        escopo.postMessage({ id: msg.id, erro: e instanceof Error ? e.message : String(e) } satisfies RespostaTexturaWorker);
      }
      cancelados.delete(msg.id);
    } finally {
      controladores.delete(msg.id);
    }
  };

  escopo.onmessage = (evento) => {
    const msg = evento.data as MensagemTextura;
    if (msg.tipo === 'cancelar') {
      cancelados.add(msg.id);
      controladores.get(msg.id)?.abort();
      return;
    }
    void atender(msg);
  };

  return () => {
    escopo.onmessage = null;
    for (const ac of controladores.values()) ac.abort();
    controladores.clear();
    cancelados.clear();
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Cliente / Pool (thread principal)

interface TarefaTextura {
  id: number;
  pedido: PedidoTexturaWorker;
  bytesFallback?: Uint8Array;
  signal?: AbortSignal;
  onAbort?: () => void;
  resolver: (r: ResultadoTexturaWorker) => void;
  rejeitar: (e: unknown) => void;
  tentativasFallback: number;
}

interface SlotWorker {
  worker: WorkerTexturaLike;
  ocupado: TarefaTextura | null;
  vivo: boolean;
}

export interface OpcoesPoolTexturas {
  /** Quantidade máxima de workers simultâneos (0 = sempre executa no fallback local assíncrono). */
  tamanho?: number;
  criarWorker?: () => WorkerTexturaLike;
}

function tamanhoPadraoPool(): number {
  const cpus = typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
    ? navigator.hardwareConcurrency
    : 4;
  return Math.min(4, Math.max(2, cpus - 1));
}

function urlBasePagina(): string {
  const base = typeof import.meta.env?.BASE_URL === 'string' ? import.meta.env.BASE_URL : '/';
  try {
    if (typeof location !== 'undefined' && location.href) {
      return new URL(base, location.href).href.replace(/\/+$/, '');
    }
  } catch { /* fallback abaixo */ }
  return base.replace(/\/+$/, '');
}

async function cederThread(): Promise<void> {
  await new Promise<void>((r) => setTimeout(r, 0));
}

async function executarFallbackLocal(tarefa: TarefaTextura): Promise<ResultadoTexturaWorker> {
  await cederThread();
  if (tarefa.signal?.aborted) throw abortError();
  const p = tarefa.pedido;
  if (p.tipo === 'procedural') {
    const res = await executarProceduralNoServidor(p.receita, p.baseUrl, p.incluirBase64, p.incluirBytes);
    const r = res.resposta;
    if (r.erro !== null) return { ok: false, codigo: 'procedural_falhou', detalhe: r.erro };
    if (!r.ok) return { ok: false, codigo: r.codigo, detalhe: r.detalhe };
    return {
      ok: true,
      bytes: r.bytes ? new Uint8Array(r.bytes) : new Uint8Array(0),
      blake3: r.blake3,
      base64: r.base64,
      largura: r.largura,
      altura: r.altura,
    };
  }
  if (p.tipo === 'bytes') {
    const bytes = tarefa.bytesFallback ?? new Uint8Array(p.bytes);
    const blake3 = blake3Hex(bytes);
    const base64 = p.incluirBase64 ? bytesToBase64(bytes) : '';
    return { ok: true, bytes, blake3, base64 };
  }
  const ac = new AbortController();
  const aoAbortar = () => ac.abort();
  tarefa.signal?.addEventListener('abort', aoAbortar, { once: true });
  try {
    const res = await executarFetchNoServidor(p.url, p.limiteBytes, p.timeoutMs, p.incluirBase64, ac.signal, p.incluirBytes);
    const r = res.resposta;
    if (r.erro !== null) return { ok: false, codigo: 'download_falhou', detalhe: r.erro };
    if (!r.ok) return { ok: false, codigo: r.codigo, detalhe: r.detalhe };
    return {
      ok: true,
      bytes: r.bytes ? new Uint8Array(r.bytes) : new Uint8Array(0),
      blake3: r.blake3,
      base64: r.base64,
      etag: r.etag,
    };
  } finally {
    tarefa.signal?.removeEventListener('abort', aoAbortar);
  }
}

export class PoolTexturas {
  private readonly maxWorkers: number;
  private readonly criarWorker: (() => WorkerTexturaLike) | null;
  private readonly slots: SlotWorker[] = [];
  private readonly fila: TarefaTextura[] = [];
  private readonly emVoo = new Set<TarefaTextura>();
  private workersInicializados = false;
  private proximoId = 1;
  private desligado = false;

  constructor(opcoes: OpcoesPoolTexturas = {}) {
    this.maxWorkers = opcoes.tamanho ?? (opcoes.criarWorker || typeof Worker === 'function' ? tamanhoPadraoPool() : 0);
    this.criarWorker =
      opcoes.criarWorker ??
      (typeof Worker === 'function'
        ? () => new Worker(new URL('./texturaWorker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerTexturaLike
        : null);
  }

  get disponivel(): boolean {
    return !this.desligado && this.maxWorkers > 0 && this.criarWorker !== null && this.slots.some((s) => s.vivo) || (!this.workersInicializados && this.maxWorkers > 0 && this.criarWorker !== null);
  }

  pendentes(): number {
    return this.fila.length + this.emVoo.size;
  }

  private garantirWorkers(): void {
    if (this.workersInicializados || this.desligado || this.maxWorkers <= 0 || !this.criarWorker) return;
    this.workersInicializados = true;
    for (let i = 0; i < this.maxWorkers; i++) {
      try {
        const w = this.criarWorker();
        const slot: SlotWorker = { worker: w, ocupado: null, vivo: true };
        w.onmessage = (ev) => this.aoMensagem(slot, ev.data as RespostaTexturaWorker);
        w.onerror = () => this.aoFalhaWorker(slot, new Error('worker de textura caiu'));
        this.slots.push(slot);
      } catch {
        break;
      }
    }
  }

  prepararProcedural(
    receita: string,
    opcoes: { baseUrl?: string; incluirBase64?: boolean; incluirBytes?: boolean; signal?: AbortSignal } = {},
  ): Promise<ResultadoTexturaWorker> {
    return this.enfileirar({
      id: 0,
      tipo: 'procedural',
      receita,
      baseUrl: opcoes.baseUrl ?? urlBasePagina(),
      incluirBase64: opcoes.incluirBase64 ?? true,
      incluirBytes: opcoes.incluirBytes ?? true,
    }, undefined, opcoes.signal);
  }

  prepararBytes(
    bytes: Uint8Array,
    opcoes: { incluirBase64?: boolean; incluirBytes?: boolean; signal?: AbortSignal } = {},
  ): Promise<ResultadoTexturaWorker> {
    // Copia de segurança só para fallback caso o worker caia e o ArrayBuffer tenha sido transferido (detached).
    const bytesTransfer = bytes.slice();
    return this.enfileirar({
      id: 0,
      tipo: 'bytes',
      bytes: paraBufferExclusivo(bytesTransfer),
      incluirBase64: opcoes.incluirBase64 ?? true,
      incluirBytes: opcoes.incluirBytes ?? true,
    }, bytes, opcoes.signal);
  }

  prepararFetch(
    url: string,
    opcoes: { limiteBytes: number; timeoutMs: number; incluirBase64?: boolean; incluirBytes?: boolean; signal?: AbortSignal },
  ): Promise<ResultadoTexturaWorker> {
    return this.enfileirar({
      id: 0,
      tipo: 'fetch',
      url,
      limiteBytes: opcoes.limiteBytes,
      timeoutMs: opcoes.timeoutMs,
      incluirBase64: opcoes.incluirBase64 ?? true,
      incluirBytes: opcoes.incluirBytes ?? true,
    }, undefined, opcoes.signal);
  }

  private enfileirar(
    pedidoBase: PedidoTexturaWorker,
    bytesFallback: Uint8Array | undefined,
    signal: AbortSignal | undefined,
  ): Promise<ResultadoTexturaWorker> {
    if (signal?.aborted) return Promise.reject(abortError());
    const id = this.proximoId++;
    const pedido = { ...pedidoBase, id };
    return new Promise((resolver, rejeitar) => {
      const tarefa: TarefaTextura = { id, pedido, bytesFallback, signal, resolver, rejeitar, tentativasFallback: 0 };
      if (signal) {
        const onAbort = () => this.cancelarTarefa(tarefa);
        tarefa.onAbort = onAbort;
        signal.addEventListener('abort', onAbort, { once: true });
      }
      this.fila.push(tarefa);
      this.despachar();
    });
  }

  private finalizar(tarefa: TarefaTextura): void {
    this.emVoo.delete(tarefa);
    if (tarefa.signal && tarefa.onAbort) {
      tarefa.signal.removeEventListener('abort', tarefa.onAbort);
      tarefa.onAbort = undefined;
    }
  }

  private cancelarTarefa(tarefa: TarefaTextura): void {
    const idx = this.fila.indexOf(tarefa);
    if (idx >= 0) {
      this.fila.splice(idx, 1);
      this.finalizar(tarefa);
      tarefa.rejeitar(abortError());
      return;
    }
    if (!this.emVoo.has(tarefa)) return;
    for (const slot of this.slots) {
      if (slot.ocupado === tarefa) {
        slot.ocupado = null;
        try {
          slot.worker.postMessage({ id: tarefa.id, tipo: 'cancelar' } satisfies CancelamentoTexturaWorker);
        } catch { /* worker já caiu */ }
        break;
      }
    }
    this.finalizar(tarefa);
    tarefa.rejeitar(abortError());
    this.despachar();
  }

  private despachar(): void {
    this.garantirWorkers();
    while (this.fila.length > 0) {
      const livre = this.slots.find((s) => s.vivo && s.ocupado === null);
      if (livre) {
        const tarefa = this.fila.shift()!;
        if (tarefa.signal?.aborted) {
          this.finalizar(tarefa);
          tarefa.rejeitar(abortError());
          continue;
        }
        livre.ocupado = tarefa;
        this.emVoo.add(tarefa);
        try {
          const transfer: Transferable[] = tarefa.pedido.tipo === 'bytes' ? [tarefa.pedido.bytes] : [];
          livre.worker.postMessage(tarefa.pedido, transfer);
        } catch {
          this.aoFalhaWorker(livre, new Error('worker falhou no postMessage'));
        }
        continue;
      }
      // Se não restou nenhum worker vivo, conclui tudo via fallback assíncrono na thread principal (sem perder nenhuma textura).
      if (!this.slots.some((s) => s.vivo)) {
        const tarefa = this.fila.shift()!;
        if (tarefa.signal?.aborted) {
          this.finalizar(tarefa);
          tarefa.rejeitar(abortError());
          continue;
        }
        this.rodarFallback(tarefa);
        continue;
      }
      break;
    }
  }

  private rodarFallback(tarefa: TarefaTextura): void {
    this.emVoo.add(tarefa);
    void executarFallbackLocal(tarefa).then(
      (res) => {
        if (!this.emVoo.has(tarefa)) return;
        this.finalizar(tarefa);
        tarefa.resolver(res);
      },
      (err) => {
        if (!this.emVoo.has(tarefa)) return;
        this.finalizar(tarefa);
        tarefa.rejeitar(err);
      },
    );
  }

  private aoMensagem(slot: SlotWorker, r: RespostaTexturaWorker): void {
    const tarefa = slot.ocupado;
    if (!tarefa || tarefa.id !== r.id) return;
    slot.ocupado = null;
    if (tarefa.signal?.aborted) {
      this.finalizar(tarefa);
      tarefa.rejeitar(abortError());
      this.despachar();
      return;
    }
    if (r.erro !== null) {
      // Falha do worker durante este pedido: tenta fallback local para não perder a textura.
      this.emVoo.delete(tarefa);
      if (tarefa.tentativasFallback === 0) {
        tarefa.tentativasFallback += 1;
        this.rodarFallback(tarefa);
      } else {
        this.finalizar(tarefa);
        tarefa.resolver({ ok: false, codigo: 'procedural_falhou', detalhe: r.erro });
      }
      this.despachar();
      return;
    }
    this.finalizar(tarefa);
    if (!r.ok) {
      tarefa.resolver({ ok: false, codigo: r.codigo, detalhe: r.detalhe });
    } else {
      tarefa.resolver({
        ok: true,
        bytes: r.bytes ? new Uint8Array(r.bytes) : new Uint8Array(0),
        blake3: r.blake3,
        base64: r.base64,
        largura: r.largura,
        altura: r.altura,
        etag: r.etag,
      });
    }
    this.despachar();
  }

  private aoFalhaWorker(slot: SlotWorker, _erro: unknown): void {
    if (!slot.vivo) return;
    slot.vivo = false;
    try {
      slot.worker.terminate();
    } catch { /* já caiu */ }
    const tarefa = slot.ocupado;
    slot.ocupado = null;
    if (tarefa && !tarefa.signal?.aborted) {
      this.emVoo.delete(tarefa);
      // Reenfileira na frente para outro worker vivo ou fallback local
      this.fila.unshift(tarefa);
    } else if (tarefa) {
      this.finalizar(tarefa);
      tarefa.rejeitar(abortError());
    }
    this.despachar();
  }

  desligar(): void {
    this.desligado = true;
    for (const slot of this.slots) {
      slot.vivo = false;
      try {
        slot.worker.terminate();
      } catch { /* ignore */ }
      if (slot.ocupado) {
        const t = slot.ocupado;
        slot.ocupado = null;
        this.finalizar(t);
        t.rejeitar(abortError());
      }
    }
    this.slots.length = 0;
    while (this.fila.length > 0) {
      const t = this.fila.shift()!;
      this.finalizar(t);
      t.rejeitar(abortError());
    }
  }
}

let poolPadrao: PoolTexturas | null = null;
export function poolDeTexturas(): PoolTexturas {
  poolPadrao ??= new PoolTexturas();
  return poolPadrao;
}

export function desligarPoolDeTexturas(): void {
  poolPadrao?.desligar();
  poolPadrao = null;
}

const ehEscopoDeWorker = (): boolean => {
  const g = globalThis as { WorkerGlobalScope?: new () => unknown; window?: unknown };
  return g.window === undefined && typeof g.WorkerGlobalScope === 'function' && (globalThis as unknown) instanceof g.WorkerGlobalScope;
};

if (ehEscopoDeWorker()) {
  instalarServidorTextura(globalThis as unknown as EscopoServidorTextura);
}
