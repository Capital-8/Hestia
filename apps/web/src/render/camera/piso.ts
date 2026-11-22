/**
 * Piso da câmera do render (F2.9; `UI §6.1/§6.2`).
 *
 * Colisão simples só com o plano horizontal do piso (sem paredes): a câmera de órbita e a de voo
 * nunca descem abaixo de `alturaMin = 0,3 m` acima de `pisoZ` (padrão `0`; projetos com terreno
 * passam a cota do terreno). O limite é aplicado ao **deslocamento**, não à pose final: a câmera
 * encosta no piso sem atravessá-lo e sem ganhar um pulo de correção entre frames.
 */

import type { SceneCamera, Vec3 } from '@hestia/plugin-api';
import { somar } from './orbit.ts';

/** Altura mínima da câmera acima do piso (`UI §6.1`: 0,3 m). */
export const ALTURA_MIN_PISO = 0.3;
/** Correção máxima por frame quando a pose já começa abaixo do piso (5 cm). */
export const PASSO_PISO_MAX = 0.05;

export interface OpcoesPiso {
  /** Altura mínima acima do piso (m); padrão `ALTURA_MIN_PISO`. */
  alturaMin?: number;
  /** Cota do piso no mundo (m); padrão `0`. */
  pisoZ?: number;
}

/** Cota mínima permitida para `position.z`. */
export function alturaDoPiso(opcoes: OpcoesPiso = {}): number {
  return (opcoes.pisoZ ?? 0) + Math.max(0, opcoes.alturaMin ?? ALTURA_MIN_PISO);
}

export interface ResultadoPiso {
  camera: SceneCamera;
  /** `true` quando o deslocamento vertical foi cortado pelo piso. */
  bloqueado: boolean;
}

/**
 * Aplica `delta` à câmera sem atravessar o piso. `moverAlvo` (padrão `true`) desloca o alvo junto,
 * preservando a orientação — o voo desliza no piso; a órbita passa `false` para manter o pivô.
 */
export function deslocarComPiso(
  camera: SceneCamera,
  delta: Vec3,
  opcoes: OpcoesPiso & { moverAlvo?: boolean } = {},
): ResultadoPiso {
  const minimo = alturaDoPiso(opcoes);
  const moverAlvo = opcoes.moverAlvo !== false;
  let dz = delta.z;
  let bloqueado = false;
  if (camera.position.z < minimo) {
    // Já abaixo do piso (ex.: `pisoZ` mudou): não afunda e só sobe se o deslocamento alcançar o piso.
    if (dz <= 0 || camera.position.z + dz < minimo) {
      dz = 0;
      bloqueado = dz !== delta.z;
    }
  } else if (camera.position.z + dz < minimo) {
    dz = minimo - camera.position.z;
    bloqueado = true;
  }
  const efetivo = { x: delta.x, y: delta.y, z: dz };
  const position = somar(camera.position, efetivo);
  const target = moverAlvo ? somar(camera.target, efetivo) : camera.target;
  return { camera: { ...camera, position, target }, bloqueado };
}

/**
 * Corrige uma pose que já está abaixo do piso, subindo no máximo `PASSO_PISO_MAX` por chamada
 * (clamp suave; nunca um salto grande entre frames). `moverAlvo` como em `deslocarComPiso`.
 */
export function elevarAoPiso(
  camera: SceneCamera,
  opcoes: OpcoesPiso & { moverAlvo?: boolean } = {},
): SceneCamera {
  const minimo = alturaDoPiso(opcoes);
  const deficit = minimo - camera.position.z;
  if (deficit <= 0) return camera;
  const subida = Math.min(deficit, PASSO_PISO_MAX);
  const moverAlvo = opcoes.moverAlvo !== false;
  return {
    ...camera,
    position: { ...camera.position, z: camera.position.z + subida },
    target: moverAlvo ? { ...camera.target, z: camera.target.z + subida } : camera.target,
  };
}
