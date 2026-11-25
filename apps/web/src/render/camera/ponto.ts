/**
 * "Ir ao ponto" da câmera do render (W28-C3b): duplo clique aproxima até ~3 m do ponto atingido.
 *
 * A direção é a do raio do clique (o mesmo que o picking da W28-C1 devolveu): a câmera para 3 m
 * antes do ponto e olha para ele, girando a vista na medida do necessário. O piso continua valendo —
 * a pose final nunca fica abaixo de `alturaDoPiso`; nesse caso a câmera sobe e olha para o ponto de
 * cima.
 */

import type { SceneCamera, Vec3 } from '@hestia/plugin-api';
import { comprimento, escalar, subtrair, vec3 } from './orbit.ts';
import { alturaDoPiso, type OpcoesPiso } from './piso.ts';

/** Distância padrão entre a câmera e o ponto depois do duplo clique (m). */
export const DISTANCIA_AO_PONTO = 3;

export interface OpcoesIrAoPonto extends OpcoesPiso {
  /** Distância final ao ponto (m); padrão `DISTANCIA_AO_PONTO`. */
  distancia?: number;
}

/**
 * Pose final de "ir ao ponto": `position = ponto − direção × min(distância, distânciaAtual)` e
 * `target = ponto`. Se o ponto já está a menos de `distância`, a câmera não recua (só reorienta).
 */
export function cameraParaPonto(camera: SceneCamera, ponto: Vec3, opcoes: OpcoesIrAoPonto = {}): SceneCamera {
  const alvo: Vec3 = { ...ponto };
  const bruto = subtrair(alvo, camera.position);
  const distanciaAtual = comprimento(bruto);
  if (distanciaAtual < 1e-9) return { ...camera, target: alvo, up: vec3(0, 0, 1) };
  const desejada = Math.max(0, opcoes.distancia ?? DISTANCIA_AO_PONTO);
  const distancia = Math.min(desejada, distanciaAtual);
  const direcao = escalar(bruto, 1 / distanciaAtual);
  const position = subtrair(alvo, escalar(direcao, distancia));
  const minimo = alturaDoPiso(opcoes);
  if (position.z < minimo) position.z = minimo;
  return { ...camera, position, target: alvo, up: vec3(0, 0, 1) };
}
