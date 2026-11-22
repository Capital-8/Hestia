/**
 * Envio coalescido de `camera.update` (F1.12/F2.9; `FLUXO §4.3`, 30 Hz no canal).
 *
 * A navegação atualiza a câmera local a cada frame; o fio recebe no máximo uma pose a cada ~33 ms
 * e sempre a última (*latest-wins*). Poses equivalentes à última enviada (≤ 1e-6 m/rad) não voltam
 * ao fio — 100 frames parados produzem um único `camera.update` e a ordem das poses é preservada.
 * Nada aqui notifica a UI.
 */

import type { SceneCamera } from '@hestia/plugin-api';
import { posesEquivalentes } from '../camera/pose.ts';
import type { RelogioSessao } from './boot.ts';

export const INTERVALO_CAMERA_MS = 33;

export class EnvioCamera {
  private timer: unknown = null;
  private suja = false;
  private ultimo = Number.NEGATIVE_INFINITY;
  private ultimaEnviada: SceneCamera | null = null;

  constructor(
    private readonly relogio: RelogioSessao,
    private readonly podeEnviar: () => boolean,
    private readonly aoEnviar: () => void,
    private readonly intervaloMs = INTERVALO_CAMERA_MS,
    private readonly poseAtual?: () => SceneCamera,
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
      if (!this.suja) return;
      this.suja = false;
      if (!this.podeEnviar()) return;
      this.ultimo = this.relogio.agora();
      if (!this.poseMudou()) return;
      this.registrarPose();
      this.aoEnviar();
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
    this.registrarPose();
    this.aoEnviar();
  }

  limpar(): void {
    if (this.timer !== null) {
      this.relogio.clearTimeout(this.timer);
      this.timer = null;
    }
    this.suja = false;
  }

  private poseMudou(): boolean {
    if (!this.poseAtual) return true;
    if (this.ultimaEnviada === null) return true;
    return !posesEquivalentes(this.poseAtual(), this.ultimaEnviada);
  }

  private registrarPose(): void {
    if (this.poseAtual) this.ultimaEnviada = this.poseAtual();
  }
}
