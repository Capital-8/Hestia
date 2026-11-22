/**
 * Inércia da câmera do render (F2.9; `UI §6.1/§6.2`).
 *
 * Integrador determinístico e **independente do frame rate**: a velocidade decai de forma
 * exponencial (`v(t+dt) = v(t)·e^(−dt/τ)`) e o deslocamento usa a integral exata do passo
 * (`Δ = v₀·τ·(1 − e^(−dt/τ))`). Compor dois passos de `dt/2` dá o mesmo resultado de um passo de
 * `dt`, então 30 Hz e 144 Hz percorrem a mesma distância no mesmo tempo simulado.
 *
 * `tauMs = 0` desliga a inércia: a velocidade e o deslocamento do passo viram zero (a câmera para
 * imediatamente ao soltar). Unidades: m/s para velocidade linear, rad/s para angular e s para
 * `dtSegundos`; `tauMs` em milissegundos.
 */

import type { Vec3 } from '@hestia/plugin-api';
import { escalar, somar, vec3 } from './orbit.ts';

/** τ padrão ao soltar botão/tecla (`UI §6.1/§6.2`): a câmera desliza e para em ~120 ms. */
export const TAU_INERCIA_MS = 120;

export interface EstadoInercia {
  /** Velocidade no início do passo (m/s ou rad/s). */
  velocidade: Vec3;
  /** Deslocamento produzido pelo passo (m ou rad), no mundo/eixos da velocidade. */
  deslocamento: Vec3;
}

export const inerciaParada = (): EstadoInercia => ({ velocidade: vec3(), deslocamento: vec3() });

/**
 * Um passo do integrador. `impulso` é somado à velocidade antes do amortecimento (uma “pancada”
 * de velocidade, ex.: soltar o arrasto); com impulso zero o estado apenas desliza e para.
 */
export function passoInercia(
  estado: EstadoInercia,
  impulso: Vec3 = vec3(),
  dtSegundos = 0,
  tauMs = TAU_INERCIA_MS,
): EstadoInercia {
  const inicial = somar(estado.velocidade, impulso);
  if (!(dtSegundos > 0)) return { velocidade: inicial, deslocamento: vec3() };
  if (!(tauMs > 0)) return { velocidade: vec3(), deslocamento: vec3() };
  const tau = tauMs / 1000;
  const decaimento = Math.exp(-dtSegundos / tau);
  return {
    velocidade: escalar(inicial, decaimento),
    deslocamento: escalar(inicial, tau * (1 - decaimento)),
  };
}

/** Módulo da velocidade (m/s ou rad/s), para decidir quando a inércia já parou. */
export function velocidadeInercia(estado: EstadoInercia): number {
  return Math.hypot(estado.velocidade.x, estado.velocidade.y, estado.velocidade.z);
}
