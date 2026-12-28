/**
 * Controle das etapas de criação de móvel/equipamento no chat:
 * (a) referências, (b) volume básico, (c) peças e materiais, (d) final ao lado da referência.
 * Em (a) e (b), quando "pedir confirmação nas etapas" está ligado (padrão), aguarda decisão da pessoa.
 */

import type { ChatDiffMedida, ChatEvent, ChatImage, ChatMovelStage, ChatStageDecision } from '../chat.ts';
import { randomHex } from './util.ts';

/** Limites de rapidez por tipo de móvel (metas do pedido à entrega; a pessoa pode pedir mais rodadas até 8). */
export const LIMITES_RAPIDEZ_MOVEL = {
  simples: { maxRodadas: 2, metaMinutos: 2 },
  curvo: { maxRodadas: 3, metaMinutos: 5 },
  complexo: { maxRodadas: 3, metaMinutos: 12 },
} as const;

/** Limite de rodadas visuais padrão do fluxo de móveis (as casas mantêm `MAX_RODADAS_VISUAIS = 1`). */
export const MAX_RODADAS_VISUAIS_MOVEL = LIMITES_RAPIDEZ_MOVEL.complexo.maxRodadas;
export const ETAPA_TIMEOUT_MS = 5 * 60_000;

export const ETAPAS_COM_CONFIRMACAO: ReadonlySet<ChatMovelStage> = new Set(['referencias', 'volume']);

export interface DadosEtapaMovel {
  readonly stage: ChatMovelStage;
  readonly title: string;
  readonly summary?: string;
  readonly diffsMm?: readonly ChatDiffMedida[];
  readonly image?: ChatImage;
}

interface EtapaPendente {
  readonly threadId: string;
  readonly resolve: (decisao: ChatStageDecision) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

export class ControladorEtapasMovel {
  private confirmarEtapas = false;
  private readonly pendentes = new Map<string, EtapaPendente>();
  private seq = 0;
  private readonly instancia = randomHex(4);

  get confirmarNasEtapas(): boolean {
    return this.confirmarEtapas;
  }

  definirConfirmarNasEtapas(valor: boolean): void {
    this.confirmarEtapas = valor;
  }

  /** Emite o evento da etapa; em (a) e (b) com confirmação ligada, aguarda a pessoa confirmar ou pedir ajuste. */
  async registrarEtapa(
    threadId: string,
    dados: DadosEtapaMovel,
    emit: (event: ChatEvent) => void,
    signal: AbortSignal,
  ): Promise<{ readonly stageId: string; readonly decisao: ChatStageDecision }> {
    this.seq += 1;
    const stageId = `etapa_${this.instancia}_${this.seq}`;
    const precisaConfirmar = this.confirmarEtapas && ETAPAS_COM_CONFIRMACAO.has(dados.stage);
    emit({
      type: 'stage',
      threadId,
      stageId,
      stage: dados.stage,
      title: dados.title,
      ...(dados.summary === undefined ? {} : { summary: dados.summary }),
      ...(dados.diffsMm === undefined ? {} : { diffsMm: dados.diffsMm }),
      ...(dados.image === undefined ? {} : { image: dados.image }),
      awaitingConfirm: precisaConfirmar,
    });
    if (!precisaConfirmar) return { stageId, decisao: { confirmado: true } };
    const decisao = await new Promise<ChatStageDecision>((resolve) => {
      const concluir = (d: ChatStageDecision): void => {
        clearTimeout(timer);
        signal.removeEventListener('abort', aoAbortar);
        this.pendentes.delete(stageId);
        resolve(d);
      };
      const aoAbortar = (): void => concluir({ confirmado: false, correcao: 'cancelado' });
      const timer = setTimeout(() => concluir({ confirmado: false, correcao: 'tempo esgotado' }), ETAPA_TIMEOUT_MS);
      this.pendentes.set(stageId, { threadId, resolve: concluir, timer });
      signal.addEventListener('abort', aoAbortar, { once: true });
    });
    return { stageId, decisao };
  }

  decidir(stageId: string, decisao: ChatStageDecision): boolean {
    const pendente = this.pendentes.get(stageId);
    if (!pendente) return false;
    pendente.resolve(decisao);
    return true;
  }

  cancelar(threadId: string): void {
    for (const pendente of [...this.pendentes.values()]) {
      if (pendente.threadId === threadId) pendente.resolve({ confirmado: false, correcao: 'cancelado' });
    }
  }
}
