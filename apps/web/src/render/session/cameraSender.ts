/**
 * Envio coalescido de `camera.update` (F1.12; `FLUXO §4.3`, 30 Hz no canal).
 *
 * A navegação atualiza a câmera local a cada frame; o fio recebe no máximo uma pose a cada ~33 ms
 * e sempre a última (*latest-wins*). Nada aqui notifica a UI.
 */

import type { RelogioSessao } from './boot.ts';

export const INTERVALO_CAMERA_MS = 33;

export class EnvioCamera {
  private timer: unknown = null;
  private suja = false;
  private ultimo = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly relogio: RelogioSessao,
    private readonly podeEnviar: () => boolean,
    private readonly aoEnviar: () => void,
    private readonly intervaloMs = INTERVALO_CAMERA_MS,
  ) {}

  /** Marca pose nova; agenda um envio quando a janela de 30 Hz abrir. */
  agendar(): void {
    if (!this.podeEnviar()) {
      this.suja = false;
      return;
    }
    this.suja = true;
    if (this.timer !== null) return;
    const espera = Math.max(0, this.intervaloMs - (this.relogio.agora() - this.ultimo));
    this.timer = this.relogio.setTimeout(() => {
      this.timer = null;
      if (this.suja) this.forcar();
    }, espera);
  }

  /** Envia agora (retomada de pausa, preparação): sempre a pose atual. */
  forcar(): void {
    if (!this.podeEnviar()) {
      this.suja = false;
      return;
    }
    this.suja = false;
    this.ultimo = this.relogio.agora();
    this.aoEnviar();
  }

  limpar(): void {
    if (this.timer !== null) {
      this.relogio.clearTimeout(this.timer);
      this.timer = null;
    }
    this.suja = false;
  }
}
