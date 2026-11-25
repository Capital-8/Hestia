/**
 * Vistas salvas da câmera do render (W28-C3b): gravar, regravar e voltar devolvem a mesma pose.
 */

import { describe, expect, it } from 'vitest';
import type { SceneCamera } from '@hestia/plugin-api';
import { cameraDaVista, poseDeVista, salvarVista, SLOTS_VISTA, vistasDoProjeto } from './vistas.ts';

const CAMERA: SceneCamera = {
  projection: 'perspective',
  position: { x: 12, y: -18, z: 10 },
  target: { x: 1, y: 2, z: 3 },
  up: { x: 0, y: 0, z: 1 },
  fovY: Math.PI / 4,
  orthoHeight: 0,
  near: 0.1,
  far: 1000,
};

const OUTRA: SceneCamera = { ...CAMERA, position: { x: -4, y: 5, z: 6 } };

describe('slots e pose', () => {
  it('os nove slots são 1…9', () => {
    expect(SLOTS_VISTA).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('salvar e voltar devolve exatamente a mesma pose', () => {
    const views = salvarVista(undefined, 3, CAMERA);
    expect(views).toEqual([
      {
        slot: 3,
        camera: {
          projection: 'perspective',
          position: { x: 12, y: -18, z: 10 },
          target: { x: 1, y: 2, z: 3 },
          up: { x: 0, y: 0, z: 1 },
          fovY: Math.PI / 4,
          orthoHeight: 0,
          near: 0.1,
          far: 1000,
        },
      },
    ]);
    expect(cameraDaVista(views, 3)).toEqual(CAMERA);
    expect(cameraDaVista(views, 2)).toBeNull();
  });

  it('regravar o mesmo slot substitui a pose e mantém a lista ordenada', () => {
    const views = salvarVista(salvarVista(undefined, 7, CAMERA), 2, OUTRA);
    const regravadas = salvarVista(views, 7, OUTRA);
    expect(regravadas.map((v) => v.slot)).toEqual([2, 7]);
    expect(cameraDaVista(regravadas, 7)).toEqual(OUTRA);
    expect(cameraDaVista(regravadas, 2)).toEqual(OUTRA);
  });

  it('slot fora de 1…9 não grava nada', () => {
    const views = salvarVista(undefined, 4, CAMERA);
    expect(salvarVista(views, 0, OUTRA)).toEqual(views);
    expect(salvarVista(views, 10, OUTRA)).toEqual(views);
  });

  it('pose inválida vinda do arquivo é descartada sem lançar', () => {
    expect(poseDeVista(null)).toBeNull();
    expect(poseDeVista({ ...CAMERA, fovY: Number.NaN })).toBeNull();
    expect(poseDeVista({ ...CAMERA, far: CAMERA.near })).toBeNull();
    expect(poseDeVista({ ...CAMERA, projection: 'outra' })).toBeNull();
    expect(vistasDoProjeto([{ slot: 1, camera: { ...CAMERA, fovY: 0 } }])).toEqual([]);
  });
});
