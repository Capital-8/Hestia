/**
 * Raycast CPU da navegação livre (W28-C1) contra um cubo conhecido.
 *
 * Literais: raio de (0,−5,0) em +y acerta a face y = −1 em (0,−1,0) a 4 m; o mesmo raio em +z
 * (céu) não acerta nada. A entidade transformada em x = +10 desloca o acerto para (10,−1,0).
 */

import { describe, expect, it } from 'vitest';
import type { SceneCamera, SceneSnapshot } from '@hestia/plugin-api';
import { IndicePickCena, pontoSobPonteiro, raioDaCamera } from './pick.ts';
import { CAMERA_TESTE } from '../session/testkit.ts';

const IDENTIDADE = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** Cubo de −1 a +1 (8 vértices, 12 triângulos) na transform dada. */
function cubo(transform: number[] = IDENTIDADE, id = 'cubo', hash = 'blake3:cubo'): SceneSnapshot {
  return {
    projectId: 'p',
    projectName: 'Pick',
    revision: 1,
    units: { length: 'm', angle: 'rad' },
    axes: { up: 'z', handedness: 'right', east: 'x', north: 'y' },
    entities: [
      {
        id,
        kind: 'box',
        transform,
        visible: true,
        mesh: {
          vertexCount: 8,
          indexCount: 36,
          positions: [
            -1, -1, -1, 1, -1, -1, 1, 1, -1, -1, 1, -1,
            -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1,
          ],
          indices: [
            0, 1, 2, 0, 2, 3,
            4, 6, 5, 4, 7, 6,
            0, 4, 5, 0, 5, 1,
            3, 2, 6, 3, 6, 7,
            0, 3, 7, 0, 7, 4,
            1, 5, 6, 1, 6, 2,
          ],
          groups: [{ start: 0, count: 36, materialId: null }],
          hash,
        },
      },
    ],
    materials: [],
    textures: [],
    camera: CAMERA_TESTE,
    overrides: {},
  };
}

const camera: SceneCamera = {
  projection: 'perspective',
  position: { x: 0, y: -5, z: 0 },
  target: { x: 0, y: 0, z: 0 },
  up: { x: 0, y: 0, z: 1 },
  fovY: Math.PI / 2,
  orthoHeight: 0,
  near: 0.1,
  far: 1000,
};

describe('IndicePickCena', () => {
  it('acerta o cubo no ponto e na distância literais', () => {
    const indice = new IndicePickCena();
    indice.atualizar(cubo());
    const acerto = indice.raio({ x: 0, y: -5, z: 0 }, { x: 0, y: 1, z: 0 });
    expect(acerto).not.toBeNull();
    expect(acerto!.entidadeId).toBe('cubo');
    expect(acerto!.distancia).toBeCloseTo(4, 10);
    expect(acerto!.ponto.x).toBeCloseTo(0, 10);
    expect(acerto!.ponto.y).toBeCloseTo(-1, 10);
    expect(acerto!.ponto.z).toBeCloseTo(0, 10);
  });

  it('erra o céu (raio para +z) e respeita maxDist', () => {
    const indice = new IndicePickCena();
    indice.atualizar(cubo());
    expect(indice.raio({ x: 0, y: -5, z: 0 }, { x: 0, y: 0, z: 1 })).toBeNull();
    expect(indice.raio({ x: 0, y: -5, z: 0 }, { x: 0, y: 1, z: 0 }, 3)).toBeNull();
    expect(indice.raio({ x: 0, y: -5, z: 0 }, { x: 0, y: 1, z: 0 }, 5)).not.toBeNull();
  });

  it('aplica a transformação da entidade (cubo em x = +10)', () => {
    const indice = new IndicePickCena();
    indice.atualizar(cubo([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 0, 0, 1]));
    const acerto = indice.raio({ x: 10, y: -5, z: 0 }, { x: 0, y: 1, z: 0 });
    expect(acerto!.ponto.x).toBeCloseTo(10, 10);
    expect(acerto!.ponto.y).toBeCloseTo(-1, 10);
    expect(acerto!.distancia).toBeCloseTo(4, 10);
  });

  it('constrói o BVH uma vez por versão de cena', () => {
    const indice = new IndicePickCena();
    const cena = cubo();
    indice.atualizar(cena);
    indice.atualizar(cena);
    expect(indice.construcoes).toBe(1);
    expect(indice.totalTriangulos()).toBe(12);
    const revisao = { ...cena, revision: 2 };
    indice.atualizar(revisao);
    expect(indice.construcoes).toBe(2);
  });

  it('ignora entidade invisível', () => {
    const cena = cubo();
    cena.entities[0]!.visible = false;
    const indice = new IndicePickCena();
    indice.atualizar(cena);
    expect(indice.raio({ x: 0, y: -5, z: 0 }, { x: 0, y: 1, z: 0 })).toBeNull();
  });
});

describe('raioDaCamera / pontoSobPonteiro', () => {
  it('o centro do buffer (50,50) mira o alvo e acerta o cubo a 4 m', () => {
    const raio = raioDaCamera(camera, 50, 50, 100, 100)!;
    expect(raio.direcao.x).toBeCloseTo(0, 10);
    expect(raio.direcao.y).toBeCloseTo(1, 10);
    expect(raio.direcao.z).toBeCloseTo(0, 10);
    const indice = new IndicePickCena();
    const acerto = pontoSobPonteiro(camera, cubo(), indice, 50, 50, 100, 100);
    expect(acerto!.distancia).toBeCloseTo(4, 10);
  });

  it('sem cena não há acerto (o chamador decide o fallback de 10 m)', () => {
    expect(pontoSobPonteiro(camera, null, new IndicePickCena(), 50, 50, 100, 100)).toBeNull();
  });
});
