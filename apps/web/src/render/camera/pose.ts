/**
 * Comparação de poses da câmera do render (F2.9; entrega `camera.update` a 30 Hz).
 *
 * Uma pose é equivalente quando posição (m), direção de olhar e `up` (rad) diferem menos que
 * `EPSILON_POSE`. A comparação é feita na **direção normalizada** (não no `target`): mover alvo e
 * posição juntos sem girar a vista não é pose nova.
 */

import type { SceneCamera } from '@hestia/plugin-api';
import { normalizar, subtrair } from './orbit.ts';

/** Limiar de deduplicação da entrega de câmera ao sidecar (`F2.9`): 1e-6 m/rad. */
export const EPSILON_POSE = 1e-6;

const naFaixa = (a: number, b: number, epsilon: number): boolean => Math.abs(a - b) <= epsilon;

export function posesEquivalentes(a: SceneCamera, b: SceneCamera, epsilon = EPSILON_POSE): boolean {
  if (
    !naFaixa(a.position.x, b.position.x, epsilon) ||
    !naFaixa(a.position.y, b.position.y, epsilon) ||
    !naFaixa(a.position.z, b.position.z, epsilon)
  ) {
    return false;
  }
  const direcaoA = normalizar(subtrair(a.target, a.position), { x: 1, y: 0, z: 0 });
  const direcaoB = normalizar(subtrair(b.target, b.position), { x: 1, y: 0, z: 0 });
  if (
    !naFaixa(direcaoA.x, direcaoB.x, epsilon) ||
    !naFaixa(direcaoA.y, direcaoB.y, epsilon) ||
    !naFaixa(direcaoA.z, direcaoB.z, epsilon)
  ) {
    return false;
  }
  return (
    naFaixa(a.up.x, b.up.x, epsilon) && naFaixa(a.up.y, b.up.y, epsilon) && naFaixa(a.up.z, b.up.z, epsilon)
  );
}
