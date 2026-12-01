import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gravarFormaUltima, lerFormaUltima } from './formaUltima.ts';

const FORMAS = ['free', 'straight', 'lshape', 'ushape'] as const;
let guardado: Map<string, string>;

beforeEach(() => {
  guardado = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => guardado.get(k) ?? null,
    setItem: (k: string, v: string) => void guardado.set(k, v),
    removeItem: (k: string) => void guardado.delete(k),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('forma lembrada por ferramenta (escada e rampa)', () => {
  it('sem escolha guardada, vale o padrão', () => {
    expect(lerFormaUltima('ramp', FORMAS, 'free')).toBe('free');
    expect(lerFormaUltima('stairRun', FORMAS, 'free')).toBe('free');
  });

  it('a forma gravada volta na próxima leitura (quem prefere a reta não troca a cada uso)', () => {
    gravarFormaUltima('ramp', 'straight');
    expect(lerFormaUltima('ramp', FORMAS, 'free')).toBe('straight');
  });

  it('cada ferramenta guarda a sua forma', () => {
    gravarFormaUltima('stairRun', 'lshape');
    gravarFormaUltima('ramp', 'ushape');
    expect(lerFormaUltima('stairRun', FORMAS, 'free')).toBe('lshape');
    expect(lerFormaUltima('ramp', FORMAS, 'free')).toBe('ushape');
  });

  it('valor guardado inválido ou de outra ferramenta cai no padrão', () => {
    guardado.set('hestia.ramp.shape', 'spiral');
    expect(lerFormaUltima('ramp', FORMAS, 'free')).toBe('free');
  });

  it('sem armazenamento (acesso lança), o padrão vale e a gravação não quebra', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('bloqueado');
      },
      setItem: () => {
        throw new Error('bloqueado');
      },
    });
    expect(lerFormaUltima('stairRun', FORMAS, 'free')).toBe('free');
    expect(() => gravarFormaUltima('stairRun', 'straight')).not.toThrow();
  });
});
