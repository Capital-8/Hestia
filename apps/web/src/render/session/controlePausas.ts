/**
 * Pausas da sessão (F1.12; `FLUXO §3.2/§3.8`): manual, aba oculta (após 5 s), aba inativa e galeria.
 * Só `hidden`/`inactive`/`gallery` retomam pelo evento correspondente; `user` só por `retomar`.
 */

import type { RelogioSessao } from './boot.ts';
import type { EventoSessao } from './machine.ts';
import type { RenderSessionState } from './types.ts';

export const PAUSA_OCULTA_MS = 5_000;

export interface AcoesPausas {
  estado(): RenderSessionState;
  aplicar(evento: EventoSessao): void;
  forcarCamera(): void;
}

export class ControlePausas {
  private timer: unknown = null;

  constructor(
    private readonly relogio: RelogioSessao,
    private readonly acoes: AcoesPausas,
  ) {}

  pausar(): void {
    this.acoes.aplicar({ tipo: 'pausar', motivo: 'user' });
  }

  retomar(): void {
    this.acoes.aplicar({ tipo: 'retomar' });
    this.acoes.forcarCamera();
  }

  /** Aba oculta pausa depois de 5 s; voltar antes disso cancela a pausa. */
  abaOculta(): void {
    if (this.acoes.estado() !== 'preview' || this.timer !== null) return;
    this.timer = this.relogio.setTimeout(() => {
      this.timer = null;
      this.acoes.aplicar({ tipo: 'aba-oculta' });
    }, PAUSA_OCULTA_MS);
  }

  abaVisivel(): void {
    this.limparTimer();
    this.acoes.aplicar({ tipo: 'aba-visivel' });
    if (this.acoes.estado() === 'preview') this.acoes.forcarCamera();
  }

  abaInativa(): void {
    this.acoes.aplicar({ tipo: 'aba-inativa' });
  }

  abaAtiva(): void {
    this.acoes.aplicar({ tipo: 'aba-ativa' });
    if (this.acoes.estado() === 'preview') this.acoes.forcarCamera();
  }

  abrirGaleria(): void {
    this.acoes.aplicar({ tipo: 'galeria-abre' });
  }

  fecharGaleria(): void {
    this.acoes.aplicar({ tipo: 'galeria-fecha' });
  }

  limpar(): void {
    this.limparTimer();
  }

  private limparTimer(): void {
    if (this.timer !== null) {
      this.relogio.clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
