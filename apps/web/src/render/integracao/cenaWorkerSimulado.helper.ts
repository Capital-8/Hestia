import type { WorkerLike } from '@hestia/engine/src/worker/cliente.ts';
import { instalarServidorCena, type ExecutorCena, type RespostaCena } from './cenaWorker.ts';
import { ExtratorDeGeometria } from './geometriaCena.ts';

export interface WorkerCenaSimulado extends WorkerLike {
  /** Mensagens que o cliente mandou (já clonadas, como no navegador). */
  enviadas: Array<{ id: number; tipo: string; projeto?: unknown; conhecidos?: string[] }>;
  /** Respostas que o worker mandou (antes de chegarem ao cliente). */
  respostas: RespostaCena[];
  /** Quantos buffers cada resposta transferiu (lista de transferência do `postMessage`). */
  transferidos: number[];
  extrator: ExecutorCena;
  quebrar(): void;
}

/**
 * Worker de cena de mentira para testes no Node: o servidor real roda no mesmo processo, cada mensagem dá a volta por
 * `structuredClone` e a resposta TRANSFERE os buffers (o `ArrayBuffer` de origem fica vazio, como no navegador).
 */
export function criarWorkerCenaSimulado(opcoes: { executor?: ExecutorCena; latenciaMs?: number } = {}): WorkerCenaSimulado {
  const latencia = opcoes.latenciaMs ?? 0;
  const extrator = opcoes.executor ?? new ExtratorDeGeometria();
  const escopo: { onmessage: ((e: { data: unknown }) => void) | null; postMessage: (m: unknown, t?: Transferable[]) => void } = {
    onmessage: null,
    postMessage: (m, transferencia = []) => {
      const copia = structuredClone(m, { transfer: transferencia });
      cliente.respostas.push(copia as RespostaCena);
      cliente.transferidos.push(transferencia.length);
      setTimeout(() => cliente.onmessage?.({ data: copia }), latencia);
    },
  };
  instalarServidorCena(escopo, extrator);
  const cliente: WorkerCenaSimulado = {
    enviadas: [],
    respostas: [],
    transferidos: [],
    extrator,
    onmessage: null,
    onerror: null,
    postMessage(m: unknown): void {
      const copia = structuredClone(m) as WorkerCenaSimulado['enviadas'][number];
      cliente.enviadas.push(copia);
      setTimeout(() => escopo.onmessage?.({ data: copia }), latencia);
    },
    terminate(): void {
      escopo.onmessage = null;
    },
    quebrar(): void {
      cliente.onerror?.({ message: 'worker de cena simulado caiu' });
    },
  };
  return cliente;
}
