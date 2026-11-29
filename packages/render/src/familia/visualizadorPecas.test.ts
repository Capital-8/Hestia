import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { previewFaceDaPeca } from './visualizadorPecas.ts';

/** Peça de 0,764 m em X, de 0,018 a 0,782 m. */
const peca = { origem: [0.018, 0, 0.3] as [number, number, number], extensao: [0.764, 0.54, 0.018] as [number, number, number] };

/** Transforma um ponto (x) pelo mesh, como o three faz com a posição e a escala. */
const mundo = (mesh: THREE.Object3D, x: number): number => new THREE.Vector3(x, 0, 0).multiply(mesh.scale).add(mesh.position).x;

describe('prévia do arrasto de uma face (escala em torno do mundo)', () => {
  it('face máxima: o mínimo fica onde estava e o máximo vai para o novo valor', () => {
    const mesh = new THREE.Object3D();
    previewFaceDaPeca(mesh, peca, 0, 0.018, 0.832, [0, 0, 0]);
    expect(mundo(mesh, 0.018)).toBeCloseTo(0.018, 9);
    expect(mundo(mesh, 0.782)).toBeCloseTo(0.832, 9);
    expect(mesh.scale.x).toBeCloseTo(0.814 / 0.764, 9);
    expect(mesh.scale.y).toBe(1);
  });

  it('face mínima: o máximo fica onde estava e o mínimo anda', () => {
    const mesh = new THREE.Object3D();
    previewFaceDaPeca(mesh, peca, 0, -0.012, 0.782, [0, 0, 0]);
    expect(mundo(mesh, 0.018)).toBeCloseTo(-0.012, 9);
    expect(mundo(mesh, 0.782)).toBeCloseTo(0.782, 9);
  });

  it('mantém o deslocamento de explosão nos outros eixos', () => {
    const mesh = new THREE.Object3D();
    previewFaceDaPeca(mesh, peca, 2, 0.3, 0.33, [0.1, 0.2, 0.3]);
    expect(mesh.position.x).toBe(0.1);
    expect(mesh.position.y).toBe(0.2);
    expect(mesh.scale.z).toBeCloseTo(0.03 / 0.018, 9);
  });
});
