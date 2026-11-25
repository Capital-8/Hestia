/**
 * Transição suave da câmera (W28-C3b): curva, interpolação e independência do frame rate.
 * Todos os valores são literais calculados à mão.
 */

import { describe, expect, it } from 'vitest';
import type { SceneCamera } from '@hestia/plugin-api';
import { DURACAO_TRANSICAO_MS, interpolarPose, suavizarTransicao, TransicaoCamera } from './transicao.ts';

const A: SceneCamera = {
  projection: 'perspective',
  position: { x: 0, y: 0, z: 10 },
  target: { x: 0, y: 0, z: 0 },
  up: { x: 0, y: 0, z: 1 },
  fovY: Math.PI / 3,
  orthoHeight: 0,
  near: 0.1,
  far: 1000,
};

const B: SceneCamera = { ...A, position: { x: 10, y: 20, z: 30 }, target: { x: 2, y: 4, z: 6 } };

describe('curva e interpolação', () => {
  it('Hermite 3t² − 2t³ nos pontos literais', () => {
    expect(suavizarTransicao(0)).toBe(0);
    expect(suavizarTransicao(0.25)).toBe(0.15625);
    expect(suavizarTransicao(0.5)).toBe(0.5);
    expect(suavizarTransicao(1)).toBe(1);
    expect(suavizarTransicao(-1)).toBe(0);
    expect(suavizarTransicao(2)).toBe(1);
  });

  it('no meio do caminho a pose é o ponto médio literal', () => {
    const pose = interpolarPose(A, B, 0.5);
    expect(pose.position).toEqual({ x: 5, y: 10, z: 20 });
    expect(pose.target).toEqual({ x: 1, y: 2, z: 3 });
    expect(pose.fovY).toBe(Math.PI / 3);
    expect(pose.orthoHeight).toBe(0);
  });
});

describe('TransicaoCamera', () => {
  it('600 ms repartidos em 30 quadros de 20 ms dão a mesma pose final de um passo', () => {
    const passos = new TransicaoCamera();
    passos.iniciar(A, B);
    let ultimoPassos: SceneCamera | null = null;
    for (let i = 0; i < 30; i += 1) ultimoPassos = passos.aoQuadro(20);

    const direto = new TransicaoCamera();
    direto.iniciar(A, B);
    const ultimoDireto = direto.aoQuadro(600);

    expect(passos.ativa()).toBe(false);
    expect(direto.ativa()).toBe(false);
    expect(ultimoPassos).toEqual(ultimoDireto);
    expect(ultimoDireto!.position).toEqual({ x: 10, y: 20, z: 30 });
    expect(ultimoDireto!.target).toEqual({ x: 2, y: 4, z: 6 });
  });

  it('três execuções do mesmo caso dão o mesmo JSON (determinismo)', () => {
    const rodar = (): string => {
      const t = new TransicaoCamera();
      t.iniciar(A, B);
      const poses: SceneCamera[] = [];
      for (let i = 0; i < 10; i += 1) {
        const p = t.aoQuadro(60);
        if (p) poses.push(p);
      }
      return JSON.stringify(poses);
    };
    expect(rodar()).toBe(rodar());
    expect(rodar()).toBe(rodar());
  });

  it('duração 0 não inicia transição e `cancelar` interrompe', () => {
    const t = new TransicaoCamera();
    t.iniciar(A, B, 0);
    expect(t.ativa()).toBe(false);
    expect(t.aoQuadro(100)).toBeNull();

    t.iniciar(A, B, DURACAO_TRANSICAO_MS);
    expect(t.ativa()).toBe(true);
    t.cancelar();
    expect(t.ativa()).toBe(false);
    expect(t.destino()).toBeNull();
  });

  it('o destino é uma cópia da pose final', () => {
    const t = new TransicaoCamera();
    t.iniciar(A, B);
    const destino = t.destino()!;
    expect(destino).toEqual(B);
    destino.position.x = 99;
    expect(t.destino()!.position.x).toBe(10);
  });
});
