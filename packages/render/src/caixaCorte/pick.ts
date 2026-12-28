import * as THREE from 'three';
import { dentroDosPlanos, trechoDoRaio, type PlanoDaCaixa } from '@hestia/model';

/**
 * Clique e encaixe com a caixa de corte: o raio começa na entrada da caixa e nada depois da saída vale. Os planos ficam
 * na própria cena (`userData`), então cada vista responde pelo seu corte.
 */

/** Recuo (m) antes da entrada: a face cortada, que está no plano, ainda é atingida. */
const RECUO = 0.002;

export function definirRecorteDoPick(raiz: THREE.Object3D, planos: readonly PlanoDaCaixa[] | null): void {
  if (planos) raiz.userData.recorte = planos;
  else delete raiz.userData.recorte;
}

export const recorteDoPick = (raiz: THREE.Object3D): readonly PlanoDaCaixa[] | null => (raiz.userData.recorte as PlanoDaCaixa[] | undefined) ?? null;

export interface RaioRecortado {
  /** Distância andada até a entrada da caixa (some às distâncias medidas depois). */
  avanco: number;
  /** O ponto (mundo) está no que se vê? */
  visivel(p: { x: number; y: number; z: number }): boolean;
}

const LIVRE: RaioRecortado = { avanco: 0, visivel: () => true };

/** Avança o raio até a caixa de `raiz`. Null: o raio nem passa por ela (não há o que clicar). */
export function recortarRaio(raiz: THREE.Object3D, raio: THREE.Ray): RaioRecortado | null {
  const planos = recorteDoPick(raiz);
  if (!planos) return LIVRE;
  const trecho = trechoDoRaio(planos, raio.origin, raio.direction);
  if (!trecho) return null;
  const avanco = Math.max(0, trecho[0] - RECUO);
  raio.origin.addScaledVector(raio.direction, avanco);
  // Folga nos planos: as superfícies sobre a própria face da caixa continuam clicáveis.
  return { avanco, visivel: (p) => dentroDosPlanos(planos, p, RECUO * 2) };
}
