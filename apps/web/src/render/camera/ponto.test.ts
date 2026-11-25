/**
 * "Ir ao ponto" (W28-C3b): a pose final fica à distância fixa do ponto, olhando para ele.
 * Valores literais calculados à mão.
 */

import { describe, expect, it } from 'vitest';
import type { SceneCamera } from '@hestia/plugin-api';
import { cameraParaPonto, DISTANCIA_AO_PONTO } from './ponto.ts';

const base = (position: { x: number; y: number; z: number }): SceneCamera => ({
  projection: 'perspective',
  position,
  target: { x: 0, y: 0, z: 0 },
  up: { x: 0, y: 0, z: 1 },
  fovY: Math.PI / 3,
  orthoHeight: 0,
  near: 0.1,
  far: 1000,
});

describe('cameraParaPonto', () => {
  it('a 10 m no eixo Z, para 3 m do ponto e olha para ele', () => {
    const pose = cameraParaPonto(base({ x: 0, y: 0, z: 10 }), { x: 0, y: 0, z: 0 });
    expect(DISTANCIA_AO_PONTO).toBe(3);
    expect(pose.position).toEqual({ x: 0, y: 0, z: 3 });
    expect(pose.target).toEqual({ x: 0, y: 0, z: 0 });
  });

  it('a 10 m no eixo Y, para em (0, −3, 0,3) olhando para a origem (piso)', () => {
    const pose = cameraParaPonto(base({ x: 0, y: -10, z: 0 }), { x: 0, y: 0, z: 0 });
    expect(pose.position).toEqual({ x: 0, y: -3, z: 0.3 });
    expect(pose.target).toEqual({ x: 0, y: 0, z: 0 });
  });

  it('se o ponto já está a menos de 3 m, não recua', () => {
    const pose = cameraParaPonto(base({ x: 0, y: 0, z: 2 }), { x: 0, y: 0, z: 0 });
    expect(pose.position).toEqual({ x: 0, y: 0, z: 2 });
    expect(pose.target).toEqual({ x: 0, y: 0, z: 0 });
  });

  it('o piso vale para a pose final: câmera abaixo de 0,3 m sobe para 0,3 m', () => {
    const pose = cameraParaPonto(base({ x: 0, y: 0, z: 0.2 }), { x: 0, y: 0, z: 0 });
    expect(pose.position).toEqual({ x: 0, y: 0, z: 0.3 });
  });

  it('ponto fora do eixo: distância final exata de 3 m', () => {
    const ponto = { x: 3, y: 0, z: 10 };
    const pose = cameraParaPonto(base({ x: 0, y: 0, z: 0 }), ponto);
    expect(pose.position.x).toBeCloseTo(2.137956, 5);
    expect(pose.position.y).toBeCloseTo(0, 6);
    expect(pose.position.z).toBeCloseTo(7.126521, 5);
    expect(Math.hypot(pose.position.x - ponto.x, pose.position.y - ponto.y, pose.position.z - ponto.z)).toBeCloseTo(3, 6);
    expect(pose.up).toEqual({ x: 0, y: 0, z: 1 });
  });
});
