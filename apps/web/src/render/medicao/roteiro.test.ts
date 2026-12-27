import { describe, expect, it } from 'vitest';
import type { SceneCamera } from '@hestia/plugin-api';
import { ESCOAMENTO_MS, FASE_MS, Roteiro } from './roteiro.ts';

const partida = { position: { x: 1, y: 2, z: 3 } } as unknown as SceneCamera;

function banco() {
  let t = 0;
  let proximo: (() => void) | null = null;
  const eventos: string[] = [];
  const posicoes: number[] = [];
  const cameras: SceneCamera[] = [];
  const fins: boolean[] = [];
  const roteiro = new Roteiro({
    alvo: {
      focar: () => eventos.push('foco'),
      retangulo: () => ({ left: 0, top: 0, width: 1000, height: 500 }),
      ponteiro: (tipo, x) => {
        if (tipo === 'pointermove') posicoes.push(x);
        else eventos.push(tipo);
      },
      tecla: (tipo, k) => eventos.push(`${tipo} ${k}`),
    },
    agora: () => t,
    agendar: (fn) => (proximo = fn),
    cancelar: () => (proximo = null),
    camera: () => partida,
    definirCamera: (c) => cameras.push(c),
    aoTerminar: (ok) => fins.push(ok),
  });
  const avancar = (ate: number, passo = 100): void => {
    while (proximo && t < ate) {
      t += passo;
      const fn: () => void = proximo;
      proximo = null;
      fn();
    }
  };
  return { roteiro, eventos, posicoes, cameras, fins, avancar };
}

describe('roteiro', () => {
  it('orbita, anda para a frente e volta e devolve a câmera ao ponto de partida', () => {
    const b = banco();
    b.roteiro.iniciar();
    b.avancar(2 * FASE_MS + ESCOAMENTO_MS + 100, 50);
    expect(b.eventos).toEqual([
      'foco', 'pointerdown', 'pointerup',
      'keydown w', 'keyup w', 'keydown s', 'keyup s', 'keydown w', 'keyup w', 'keydown s', 'keyup s',
    ]);
    expect(Math.max(...b.posicoes)).toBeCloseTo(700, 0);
    expect(Math.min(...b.posicoes)).toBeCloseTo(300, 0);
    // Repõe a pose antes de andar e de novo no fim.
    expect(b.cameras).toEqual([partida, partida]);
    expect(b.fins).toEqual([true]);
    expect(b.roteiro.rodando()).toBe(false);
  });

  it('o mesmo percurso nas duas execuções', () => {
    const a = banco();
    const b = banco();
    for (const x of [a, b]) {
      x.roteiro.iniciar();
      x.avancar(FASE_MS);
    }
    expect(a.posicoes).toEqual(b.posicoes);
  });

  it('para com a interação: solta o que segurava e não mexe mais na câmera', () => {
    const b = banco();
    b.roteiro.iniciar();
    b.avancar(FASE_MS + 500);
    b.roteiro.interromper();
    b.avancar(3 * FASE_MS);
    expect(b.eventos.slice(-2)).toEqual(['keydown w', 'keyup w']);
    expect(b.fins).toEqual([false]);
    // Só a reposição do começo da caminhada; a interrupção não mexe na câmera.
    expect(b.cameras).toEqual([partida]);
  });
});
