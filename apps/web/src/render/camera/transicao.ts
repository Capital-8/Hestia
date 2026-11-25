/**
 * Transição suave de câmera da view Render (W28-C3b).
 *
 * Duplo clique, `F`/`Home` e vistas salvas não saltam: a pose interpola em `DURACAO_TRANSICAO_MS`
 * (~0,6 s, como no Enscape) com curva de Hermite (`3t² − 2t³`). A interpolação é determinística e
 * independente do frame rate: o progresso é medido em tempo, não em quadros. Posição, alvo, `up`,
 * FOV e altura ortográfica interpolam; projeção e planos de corte vêm do destino.
 */

import type { SceneCamera, Vec3 } from '@hestia/plugin-api';
import { normalizar, vec3 } from './orbit.ts';

/** Duração da transição em milissegundos (ficha W28-C3: ~0,6 s). */
export const DURACAO_TRANSICAO_MS = 600;

/** Curva de Hermite da transição: `0` no início, `1` no fim, sem velocidade nas pontas. */
export function suavizarTransicao(progresso: number): number {
  const t = Number.isFinite(progresso) ? Math.min(1, Math.max(0, progresso)) : 0;
  return t * t * (3 - 2 * t);
}

function interpolarVetor(de: Vec3, para: Vec3, t: number): Vec3 {
  return {
    x: de.x + (para.x - de.x) * t,
    y: de.y + (para.y - de.y) * t,
    z: de.z + (para.z - de.z) * t,
  };
}

/** Pose no progresso `progresso` (0..1) entre `de` e `para`, já suavizada. */
export function interpolarPose(de: SceneCamera, para: SceneCamera, progresso: number): SceneCamera {
  const t = suavizarTransicao(progresso);
  return {
    ...para,
    position: interpolarVetor(de.position, para.position, t),
    target: interpolarVetor(de.target, para.target, t),
    up: normalizar(interpolarVetor(de.up, para.up, t), para.up),
    fovY: de.fovY + (para.fovY - de.fovY) * t,
    orthoHeight: de.orthoHeight + (para.orthoHeight - de.orthoHeight) * t,
  };
}

/** Estado da transição em curso; a entrada da câmera o avança em `aoQuadro`. */
export class TransicaoCamera {
  private de: SceneCamera | null = null;
  private para: SceneCamera | null = null;
  private decorridoMs = 0;
  private duracaoMs = DURACAO_TRANSICAO_MS;

  constructor(private readonly duracaoPadraoMs = DURACAO_TRANSICAO_MS) {}

  iniciar(de: SceneCamera, para: SceneCamera, duracaoMs = this.duracaoPadraoMs): void {
    if (!(duracaoMs > 0)) {
      this.cancelar();
      return;
    }
    this.de = { ...de, position: { ...de.position }, target: { ...de.target }, up: { ...de.up } };
    this.para = { ...para, position: { ...para.position }, target: { ...para.target }, up: { ...para.up } };
    this.decorridoMs = 0;
    this.duracaoMs = duracaoMs;
  }

  /** Avança a transição; devolve a pose do quadro ou `null` quando não há transição ativa. */
  aoQuadro(dtMs: number): SceneCamera | null {
    if (!this.ativa() || this.de === null || this.para === null) return null;
    this.decorridoMs += Number.isFinite(dtMs) && dtMs > 0 ? dtMs : 0;
    const progresso = Math.min(1, this.decorridoMs / this.duracaoMs);
    const pose = interpolarPose(this.de, this.para, progresso);
    if (progresso >= 1) this.cancelar();
    return pose;
  }

  ativa(): boolean {
    return this.de !== null && this.para !== null;
  }

  cancelar(): void {
    this.de = null;
    this.para = null;
    this.decorridoMs = 0;
  }

  /** Pose final, útil para testes/sincronização (não avança a transição). */
  destino(): SceneCamera | null {
    return this.para ? { ...this.para, position: { ...this.para.position }, target: { ...this.para.target }, up: { ...this.para.up } } : null;
  }
}

/** Atalho para uma pose parada (sem transição). */
export const poseParada = (camera: SceneCamera): SceneCamera => ({
  ...camera,
  position: { ...camera.position },
  target: { ...camera.target },
  up: { ...camera.up },
});

/** `up` padrão do mundo (Z para cima). */
export const UP_MUNDO = vec3(0, 0, 1);
