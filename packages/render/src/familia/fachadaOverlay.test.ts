import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { pontoNoPlanoDaFachada } from './fachadaOverlay.ts';

describe('pontoNoPlanoDaFachada', () => {
  it('raio de frente (de y negativo para y positivo) cruza o plano y = 0 no ponto certo, em mm', () => {
    const raio = new THREE.Ray(new THREE.Vector3(0.4, -2, 1.25), new THREE.Vector3(0, 1, 0));
    expect(pontoNoPlanoDaFachada(raio, 0)).toEqual({ xMm: 400, zMm: 1250 });
  });
  it('raio inclinado: avança até o plano', () => {
    const raio = new THREE.Ray(new THREE.Vector3(0, -2, 0), new THREE.Vector3(0.1, 1, 0.2).normalize());
    const p = pontoNoPlanoDaFachada(raio, 0)!;
    expect(p.xMm).toBeCloseTo(200, 6);
    expect(p.zMm).toBeCloseTo(400, 6);
  });
  it('raio paralelo ao plano ou apontando para longe não acha ponto', () => {
    expect(pontoNoPlanoDaFachada(new THREE.Ray(new THREE.Vector3(0, -2, 0), new THREE.Vector3(1, 0, 0)), 0)).toBeNull();
    expect(pontoNoPlanoDaFachada(new THREE.Ray(new THREE.Vector3(0, -2, 0), new THREE.Vector3(0, -1, 0)), 0)).toBeNull();
  });
});
