import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { pontoNoMelhorPlanoDoEixo } from './planoEixo.ts';

/** Perspectiva de 90° em (0, 0, 10), olhando para a origem (visada em -Z). */
function perspectivaDeCima(): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(90, 1, 0.1, 100);
  camera.position.set(0, 0, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  return camera;
}

/** Ortográfica de meia-largura 2 e meia-altura 2 em (0, 0, 10), olhando para a origem (visada em -Z). */
function ortograficaDeCima(): THREE.OrthographicCamera {
  const camera = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.1, 100);
  camera.position.set(0, 0, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  return camera;
}

describe('pontoNoMelhorPlanoDoEixo', () => {
  it('NDC central na perspectiva de cima, eixo X pela origem: devolve a origem', () => {
    const ponto = pontoNoMelhorPlanoDoEixo(perspectivaDeCima(), { x: 0, y: 0 }, { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 });
    expect(ponto).not.toBeNull();
    expect(ponto!.x).toBeCloseTo(0, 6);
    expect(ponto!.y).toBeCloseTo(0, 6);
    expect(ponto!.z).toBeCloseTo(0, 6);
  });

  it('ortográfica de cima, eixo X pela origem, NDC (0,5; 0,25): o plano é z = 0 e o ponto é (1; 0,5; 0)', () => {
    // Meia-largura 2 m: NDC x 0,5 vale 1 m. Meia-altura 2 m: NDC y 0,25 vale 0,5 m. O plano que contém X e encara a câmera é z = 0.
    const ponto = pontoNoMelhorPlanoDoEixo(ortograficaDeCima(), { x: 0.5, y: 0.25 }, { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 });
    expect(ponto).not.toBeNull();
    expect(ponto!.x).toBeCloseTo(1, 6);
    expect(ponto!.y).toBeCloseTo(0.5, 6);
    expect(ponto!.z).toBeCloseTo(0, 6);
  });

  it('eixo paralelo à visada (Z, com a câmera em (0, 0, 10)) devolve null', () => {
    // O produto câmera × eixo é zero: não há plano que contenha o eixo e encare a câmera.
    const ponto = pontoNoMelhorPlanoDoEixo(perspectivaDeCima(), { x: 0, y: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
    expect(ponto).toBeNull();
  });
});
