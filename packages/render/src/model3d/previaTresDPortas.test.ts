import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PreviaTresD, RAIO_PORTA_ATIVA_3D, RAIO_PORTA_LIVRE_3D } from './previaTresD.ts';

/** Maior distância de um vértice ao centro da porta desenhada. */
function raioDesenhado(grupo: THREE.Group, centro: readonly [number, number, number]): number {
  let max = 0;
  for (const filho of grupo.children) {
    if (!(filho instanceof THREE.LineSegments)) continue;
    const pos = filho.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      max = Math.max(max, Math.hypot(pos.getX(i) - centro[0], pos.getY(i) - centro[1], pos.getZ(i) - centro[2]));
    }
  }
  return max;
}

describe('marcadores de porta no 3D', () => {
  it('a porta livre e a ativa desenham anéis maiores, com área de clique/hover generosa', () => {
    const raiz = new THREE.Scene();
    const previa = new PreviaTresD(raiz);
    const centro: [number, number, number] = [1, 2, 3];
    previa.atualizar([{ a: centro, b: centro, point: centro, portKind: 'livre', normal: [0, 0, 1] }]);
    expect(raioDesenhado(previa.grupo, centro)).toBeGreaterThanOrEqual(RAIO_PORTA_LIVRE_3D - 1e-6);
    expect(RAIO_PORTA_LIVRE_3D).toBeGreaterThanOrEqual(0.05);

    previa.atualizar([{ a: centro, b: centro, point: centro, portKind: 'ativa', normal: [0, 0, 1] }]);
    expect(raioDesenhado(previa.grupo, centro)).toBeGreaterThanOrEqual(RAIO_PORTA_ATIVA_3D - 1e-6);
    expect(RAIO_PORTA_ATIVA_3D).toBeGreaterThan(RAIO_PORTA_LIVRE_3D);
    previa.destruir();
  });
});
