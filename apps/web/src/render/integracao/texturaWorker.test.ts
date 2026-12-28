/**
 * Pool de workers de textura: decodificação, PNG determinístico, hash BLAKE3 único e base64 fora da thread principal,
 * com buffers transferidos (zero cópia), fallback automático quando um worker cai no meio do voo e cancelamento limpo.
 */

import { describe, expect, it } from 'vitest';
import { blake3Hex, bytesToBase64 } from '@hestia/model';
import { codificarPngRgba } from '@hestia/render';
import {
  PoolTexturas,
  instalarServidorTextura,
  type EscopoServidorTextura,
  type MensagemTextura,
  type RespostaTexturaWorker,
  type WorkerTexturaLike,
} from './texturaWorker.ts';

function criarWorkerSimulado(opts: {
  latenciaMs?: number;
  falharNoPedido?: number;
  modoFalha?: 'onerror' | 'erro-msg' | 'throw-post';
} = {}): WorkerTexturaLike & {
  enviadas: MensagemTextura[];
  transferidos: number[];
  terminado: boolean;
  quebrar(): void;
} {
  let clienteMsg: ((ev: { data: unknown }) => void) | null = null;
  let clienteErr: ((ev: unknown) => void) | null = null;
  let pedidos = 0;
  const enviadas: MensagemTextura[] = [];
  const transferidos: number[] = [];
  let terminado = false;

  const escopo: EscopoServidorTextura = {
    onmessage: null,
    postMessage(msg, transfer) {
      if (terminado) return;
      transferidos.push(transfer?.length ?? 0);
      setTimeout(() => {
        if (terminado) return;
        clienteMsg?.({ data: msg });
      }, opts.latenciaMs ?? 2);
    },
  };
  instalarServidorTextura(escopo);

  const worker: WorkerTexturaLike & {
    enviadas: MensagemTextura[];
    transferidos: number[];
    terminado: boolean;
    quebrar(): void;
  } = {
    enviadas,
    transferidos,
    get terminado() {
      return terminado;
    },
    set onmessage(fn) {
      clienteMsg = fn;
    },
    get onmessage() {
      return clienteMsg;
    },
    set onerror(fn) {
      clienteErr = fn;
    },
    get onerror() {
      return clienteErr;
    },
    postMessage(msg, _transfer) {
      if (terminado) return;
      enviadas.push(msg as MensagemTextura);
      if ((msg as MensagemTextura).tipo === 'cancelar') {
        escopo.onmessage?.({ data: msg });
        return;
      }
      pedidos += 1;
      if (opts.falharNoPedido && pedidos === opts.falharNoPedido) {
        if (opts.modoFalha === 'throw-post') throw new Error('worker morreu no postMessage');
        if (opts.modoFalha === 'erro-msg') {
          setTimeout(() => {
            const resp: RespostaTexturaWorker = { id: (msg as { id: number }).id, erro: 'falha simulada no worker' };
            clienteMsg?.({ data: resp });
          }, 1);
          return;
        }
        setTimeout(() => worker.quebrar(), 1);
        return;
      }
      escopo.onmessage?.({ data: msg });
    },
    terminate() {
      terminado = true;
    },
    quebrar() {
      terminado = true;
      clienteErr?.(new Error('worker caiu no meio do voo'));
    },
  };
  return worker;
}

describe('texturaWorker (pool, transferables, queda e cancelamento)', () => {
  it('gera PNG procedural, hash BLAKE3 único e base64 no worker com buffer transferido', async () => {
    const w = criarWorkerSimulado();
    const pool = new PoolTexturas({ tamanho: 1, criarWorker: () => w });
    const res = await pool.prepararProcedural('proc:brick:#aa4422:#cccccc');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.blake3).toBe(blake3Hex(res.bytes));
    expect(res.base64).toBe(bytesToBase64(res.bytes));
    expect(w.transferidos[0]).toBeGreaterThanOrEqual(1);
    pool.desligar();
  });

  it('quando um worker cai no meio do lote, conclui todas as texturas via fallback com hashes idênticos', async () => {
    const referenciaPool = new PoolTexturas({ tamanho: 0 });
    const receitas = ['comp_carvalho', 'comp_branco', 'proc:tile:#ffffff:#333333', 'comp_marmore_escuro'];
    const esperados = new Map<string, string>();
    for (const r of receitas) {
      const x = await referenciaPool.prepararProcedural(r);
      expect(x.ok).toBe(true);
      if (x.ok) esperados.set(r, x.blake3);
    }

    let criados = 0;
    const pool = new PoolTexturas({
      tamanho: 2,
      criarWorker: () => {
        criados += 1;
        // Primeiro worker cai no 1º pedido; segundo responde erro no 1º pedido.
        if (criados === 1) return criarWorkerSimulado({ falharNoPedido: 1, modoFalha: 'onerror' });
        return criarWorkerSimulado({ falharNoPedido: 1, modoFalha: 'erro-msg' });
      },
    });
    const resultados = await Promise.all(receitas.map((r) => pool.prepararProcedural(r)));
    expect(resultados.every((r) => r.ok)).toBe(true);
    receitas.forEach((r, i) => {
      const item = resultados[i]!;
      expect(item.ok && item.blake3).toBe(esperados.get(r));
    });
    pool.desligar();
  });

  it('transmite ArrayBuffer de imagem/bytes sem clonar e devolve hash exato', async () => {
    const w = criarWorkerSimulado();
    const pool = new PoolTexturas({ tamanho: 1, criarWorker: () => w });
    const bytes = codificarPngRgba(2, 2, new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]));
    const esperado = blake3Hex(bytes);
    const res = await pool.prepararBytes(bytes);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.blake3).toBe(esperado);
    expect(res.base64).toBe(bytesToBase64(bytes));
    expect(w.transferidos[0]).toBeGreaterThanOrEqual(1);
    pool.desligar();
  });

  it('cancelamento via AbortSignal aborta pendentes sem promessas presas nem crescimento de fila', async () => {
    const w = criarWorkerSimulado({ latenciaMs: 40 });
    const pool = new PoolTexturas({ tamanho: 1, criarWorker: () => w });
    const ac = new AbortController();
    const p1 = pool.prepararProcedural('comp_carvalho', { signal: ac.signal });
    const p2 = pool.prepararProcedural('comp_branco', { signal: ac.signal });
    ac.abort();
    await expect(p1).rejects.toMatchObject({ name: 'AbortError' });
    await expect(p2).rejects.toMatchObject({ name: 'AbortError' });
    expect(pool.pendentes()).toBe(0);
    expect(w.enviadas.some((m) => m.tipo === 'cancelar')).toBe(true);
    pool.desligar();
  });
});
