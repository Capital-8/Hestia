/**
 * Piso da câmera (F2.9; `UI §6.1/§6.2`): voo e órbita nunca descem abaixo de 0,3 m acima do piso,
 * sem atravessar o plano e sem salto de correção entre frames.
 */

import { describe, expect, it } from 'vitest';
import type { SceneCamera } from '@hestia/plugin-api';
import { voarInercial } from './fly.ts';
import { vec3 } from './orbit.ts';
import { alturaDoPiso, deslocarComPiso, elevarAoPiso, PASSO_PISO_MAX } from './piso.ts';
import type { EstadoInercia } from './inercia.ts';
import { CAMERA_TESTE } from '../session/testkit.ts';

const cameraEm = (z: number): SceneCamera => ({
  ...CAMERA_TESTE,
  position: { x: 0, y: 0, z },
  target: { x: 1, y: 0, z },
});

const caindo = (vz: number): EstadoInercia => ({ velocidade: vec3(0, 0, vz), deslocamento: vec3() });

function simularVoo(inicial: SceneCamera, estadoInicial: EstadoInercia, passos: number, opcoes = {}) {
  let camera = inicial;
  let estado = estadoInicial;
  let menorZ = camera.position.z;
  for (let i = 0; i < passos; i += 1) {
    const resultado = voarInercial(camera, estado, { frente: 0, direita: 0, cima: 0 }, 1 / 60, 0, opcoes);
    camera = resultado.camera;
    estado = resultado.estado;
    menorZ = Math.min(menorZ, camera.position.z);
  }
  return { camera, estado, menorZ };
}

describe('piso do voo', () => {
  it('câmera a z = 0,5 com impulso para baixo de 5 m/s por 1 s termina em z = 0,3', () => {
    const { camera, menorZ } = simularVoo(cameraEm(0.5), caindo(-5), 60);
    expect(camera.position.z).toBeCloseTo(0.3, 6);
    expect(menorZ).toBeGreaterThanOrEqual(0.3 - 1e-12);
  });

  it('com pisoZ = 2 termina em z = 2,3', () => {
    const { camera } = simularVoo(cameraEm(2.5), caindo(-5), 60, { pisoZ: 2 });
    expect(camera.position.z).toBeCloseTo(2.3, 6);
  });

  it('encosta no piso sem pulo de correção e continua deslizando na horizontal', () => {
    const { camera } = simularVoo(cameraEm(0.5), { velocidade: vec3(2, 0, -5), deslocamento: vec3() }, 120);
    expect(camera.position.z).toBeCloseTo(0.3, 6);
    // v0 = 2 m/s na horizontal; a câmera anda 0,2400 m até parar (literal).
    expect(camera.position.x).toBeCloseTo(0.24, 4);
  });
});

describe('deslocarComPiso/elevarAoPiso', () => {
  it('corta o deslocamento vertical no plano e sinaliza o bloqueio', () => {
    const { camera, bloqueado } = deslocarComPiso(cameraEm(0.5), vec3(0, 0, -1));
    expect(bloqueado).toBe(true);
    expect(camera.position.z).toBeCloseTo(0.3, 9);
    expect(camera.target.z).toBeCloseTo(0.3, 9);
  });

  it('com moverAlvo = false o pivô da órbita fica no lugar', () => {
    const { camera } = deslocarComPiso(cameraEm(0.5), vec3(0, 0, -1), { moverAlvo: false });
    expect(camera.position.z).toBeCloseTo(0.3, 9);
    expect(camera.target.z).toBeCloseTo(0.5, 9);
  });

  it('correção de pose já abaixo do piso sobe no máximo 5 cm por frame', () => {
    const subida = elevarAoPiso(cameraEm(0));
    expect(subida.position.z).toBeCloseTo(PASSO_PISO_MAX, 9);
    expect(alturaDoPiso({ pisoZ: 2 })).toBe(2.3);
  });
});
