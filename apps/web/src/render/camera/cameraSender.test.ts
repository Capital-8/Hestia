/**
 * Entrega de câmera ao sidecar (F2.9): deduplicação de poses equivalentes (≤ 1e-6 m/rad) mantendo
 * a ordem. 100 frames parados produzem um único `camera.update`.
 */

import { describe, expect, it } from 'vitest';
import type { SceneCamera } from '@hestia/plugin-api';
import { EnvioCamera } from '../session/cameraSender.ts';
import type { RelogioSessao } from '../session/boot.ts';
import { EPSILON_POSE, posesEquivalentes } from './pose.ts';
import { CAMERA_TESTE } from '../session/testkit.ts';

class RelogioFalso implements RelogioSessao {
  t = 0;
  private proximo = 1;
  private tarefas = new Map<number, { quando: number; fn: () => void }>();

  setTimeout(fn: () => void, ms: number): unknown {
    const id = this.proximo++;
    this.tarefas.set(id, { quando: this.t + ms, fn });
    return id;
  }

  clearTimeout(id: unknown): void {
    if (typeof id === 'number') this.tarefas.delete(id);
  }

  agora(): number {
    return this.t;
  }

  avancar(ms: number): void {
    const alvo = this.t + ms;
    for (;;) {
      let escolhida: [number, { quando: number; fn: () => void }] | null = null;
      for (const item of this.tarefas) {
        if (item[1].quando > alvo) continue;
        if (!escolhida || item[1].quando < escolhida[1].quando) escolhida = item;
      }
      if (!escolhida) break;
      this.tarefas.delete(escolhida[0]);
      this.t = escolhida[1].quando;
      escolhida[1].fn();
    }
    this.t = alvo;
  }
}

const poseEm = (x: number): SceneCamera => ({
  ...CAMERA_TESTE,
  position: { ...CAMERA_TESTE.position, x },
});

describe('posesEquivalentes', () => {
  it('trata 1e-6 m/rad como o limite de deduplicação', () => {
    const base = poseEm(1);
    expect(EPSILON_POSE).toBe(1e-6);
    expect(posesEquivalentes(base, poseEm(1))).toBe(true);
    expect(posesEquivalentes(base, poseEm(1 + 1e-7))).toBe(true);
    expect(posesEquivalentes(base, poseEm(1 + 1e-3))).toBe(false);
    const girada: SceneCamera = { ...base, target: { ...base.target, y: base.target.y + 0.5 } };
    expect(posesEquivalentes(base, girada)).toBe(false);
  });
});

describe('EnvioCamera — deduplicação', () => {
  it('100 frames parados enviam uma pose só', () => {
    const relogio = new RelogioFalso();
    let pose = poseEm(1);
    let envios = 0;
    const envio = new EnvioCamera(
      relogio,
      () => true,
      () => {
        envios += 1;
      },
      33,
      () => pose,
    );
    for (let i = 0; i < 100; i += 1) {
      envio.agendar();
      relogio.avancar(33);
    }
    expect(envios).toBe(1);

    pose = poseEm(1.001);
    envio.agendar();
    relogio.avancar(33);
    expect(envios).toBe(2);
  });

  it('mantém a ordem das poses e não envia a repetição imediata', () => {
    const relogio = new RelogioFalso();
    let pose = poseEm(1);
    const enviadas: number[] = [];
    const envio = new EnvioCamera(
      relogio,
      () => true,
      () => {
        enviadas.push(pose.position.x);
      },
      33,
      () => pose,
    );
    for (const x of [1, 2, 2, 3, 1]) {
      pose = poseEm(x);
      envio.agendar();
      relogio.avancar(33);
    }
    expect(enviadas).toEqual([1, 2, 3, 1]);
  });
});
