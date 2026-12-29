/** Política de gravação do chat: "Confirmar antes de aplicar" e agrupamento do pedido em UM passo de desfazer. */

import type { ChatEvent } from '../chat.ts';
import type { ChatToolContext } from './tools.ts';
import { randomHex } from './util.ts';

export const PROPOSTA_TIMEOUT_MS = 5 * 60_000;

interface Pendente {
  readonly threadId: string;
  readonly resolve: (aplicar: boolean) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

export class PoliticaDeGravacao {
  private confirmar = true;
  private readonly pendentes = new Map<string, Pendente>();
  private seq = 0;
  private readonly instancia = randomHex(4);

  get confirmarAntes(): boolean {
    return this.confirmar;
  }

  definirConfirmarAntes(valor: boolean): void {
    this.confirmar = valor;
  }

  contexto(threadId: string, emit: (event: ChatEvent) => void, signal: AbortSignal): ChatToolContext {
    this.seq += 1;
    const group = `chat_${this.instancia}_${this.seq}`;
    let decisao: boolean | undefined;
    let aplicados = 0;
    return {
      group,
      aoAplicar: () => {
        aplicados += 1;
        emit({ type: 'applied', threadId, count: aplicados });
      },
      permitir: async (proposta) => {
        if (!this.confirmar && !proposta.forcar) return true;
        if (decisao !== undefined) return decisao;
        const proposalId = `prop_${this.instancia}_${++this.seq}`;
        decisao = await new Promise<boolean>((resolve) => {
          const concluir = (aplicar: boolean): void => {
            clearTimeout(timer);
            signal.removeEventListener('abort', aoAbortar);
            this.pendentes.delete(proposalId);
            resolve(aplicar);
          };
          const aoAbortar = (): void => concluir(false);
          const timer = setTimeout(() => concluir(false), PROPOSTA_TIMEOUT_MS);
          this.pendentes.set(proposalId, { threadId, resolve: concluir, timer });
          signal.addEventListener('abort', aoAbortar, { once: true });
          emit({ type: 'proposal', threadId, proposalId, title: proposta.title, summary: proposta.summary, ...(proposta.detalhe ? { detalhe: proposta.detalhe } : {}) });
        });
        return decisao;
      },
    };
  }

  decidir(proposalId: string, aplicar: boolean): boolean {
    const pendente = this.pendentes.get(proposalId);
    if (!pendente) return false;
    pendente.resolve(aplicar);
    return true;
  }

  cancelar(threadId: string): void {
    for (const pendente of [...this.pendentes.values()]) {
      if (pendente.threadId === threadId) pendente.resolve(false);
    }
  }
}
