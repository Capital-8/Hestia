import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { posicaoDaFace, type CaixaCorte } from '@hestia/model';
import { deslocamentoDaFace, moverCaixa, pontaNaTela } from './caixaCorteTela.ts';

const caixa: CaixaCorte = { ativa: true, giro: 0, centro: { x: 0.013, y: 0.027, z: 0 }, tam: { x: 4, y: 4, z: 2 } };
const tela = { width: 800, height: 600 };
const camera = new THREE.PerspectiveCamera(50, 800 / 600, 0.1, 100);
camera.up.set(0, 0, 1);
camera.position.set(6, -10, 9);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld();
const em = (x: number, y: number, z: number): { x: number; y: number } => pontaNaTela({ x, y, z }, camera, tela)!;

describe('alças da caixa de corte', () => {
  it('mover leva a caixa na horizontal sem mudar o tamanho', () => {
    const m = moverCaixa(caixa, camera, tela, em(0, 0, 1), em(1.5, 0.5, 1), false);
    expect(m.tam).toEqual(caixa.tam);
    expect(m.centro.x).toBeCloseTo(1.513, 6);
    expect(m.centro.z).toBe(0);
  });

  it('com a grade ligada a face para no múltiplo do passo', () => {
    const f = deslocamentoDaFace(caixa, 'xMax', camera, tela, em(2.013, 0.027, 0), em(3.3, 0.027, 0), false, 0.5);
    expect(posicaoDaFace(f, 'xMax')).toBeCloseTo(3.5, 9);
    const m = moverCaixa(caixa, camera, tela, em(0, 0, 1), em(1.1, 0, 1), false, 0.5);
    expect(posicaoDaFace(m, 'xMin')).toBeCloseTo(-1, 9);
  });
});
