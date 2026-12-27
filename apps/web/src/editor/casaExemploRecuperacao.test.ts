import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildTemplate, type Project } from '@hestia/model';

const exemplo = vi.hoisted(() => ({ atual: null as unknown }));
vi.mock('./casaExemplo.ts', () => ({ abrirCopiaCasaExemplo: () => Promise.resolve(exemplo.atual as Project) }));

import { editor as ed } from './controller.ts';
import { AUTOSAVE_KEY } from './storage.ts';

const NAO_SALVO = JSON.stringify({ nextOrder: 9, trabalho: 'da pessoa' });

describe('casa-exemplo e a cópia de recuperação', () => {
  const guardado = new Map<string, string>();

  beforeEach(() => {
    vi.useFakeTimers();
    guardado.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => guardado.get(k) ?? null,
      setItem: (k: string, v: string) => void guardado.set(k, v),
      removeItem: (k: string) => void guardado.delete(k),
    });
    exemplo.atual = buildTemplate('blank', 'pt');
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('abrir a casa só para olhar mantém o projeto não salvo de antes', async () => {
    guardado.set(AUTOSAVE_KEY, NAO_SALVO);
    await ed.abrirCasaExemplo();
    vi.advanceTimersByTime(10_000);
    expect(guardado.get(AUTOSAVE_KEY)).toBe(NAO_SALVO);
    expect(ed.temProjetoNaoSalvo()).toBe(true);
  });

  it('depois de editar, a cópia da casa passa a ser guardada como qualquer projeto', async () => {
    guardado.set(AUTOSAVE_KEY, NAO_SALVO);
    await ed.abrirCasaExemplo();
    vi.advanceTimersByTime(10_000);
    ed.load({ ...ed.project }, 'casa-exemplo.hestia.json');
    vi.advanceTimersByTime(10_000);
    expect(guardado.get(AUTOSAVE_KEY)).not.toBe(NAO_SALVO);
  });
});
