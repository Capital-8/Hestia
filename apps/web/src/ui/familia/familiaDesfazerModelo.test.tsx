import { createRequire } from 'node:module';
import type React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FAMILIA_GERADOR_CADEIRA } from '@hestia/model';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FamiliaOpcoesMovel } from './FamiliaOpcoesMovel.tsx';
import { resolucaoCorrente, useFamilia } from './familiaStore.ts';

/*
 * D20: trocar o modelo no painel de opções do móvel grava um passo "Modelo do móvel"; desfazer volta o modelo e resolve
 * exatamente os mesmos parâmetros e peças de antes.
 */

vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  const vivo = ((subscribe: never, getSnapshot: never) => real.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)) as typeof real.useSyncExternalStore;
  return { ...real, useSyncExternalStore: vivo, default: { ...real, useSyncExternalStore: vivo } };
});

const reactReal = createRequire(import.meta.url)('react') as typeof React;
const original = reactReal.useSyncExternalStore;

beforeAll(() => {
  reactReal.useSyncExternalStore = ((subscribe: never, getSnapshot: never) => original(subscribe, getSnapshot, getSnapshot)) as typeof React.useSyncExternalStore;
});

afterAll(() => {
  reactReal.useSyncExternalStore = original;
});

const estado = () => useFamilia.getState();

beforeEach(() => {
  estado().novaFamilia(structuredClone(FAMILIA_GERADOR_CADEIRA));
  estado().set({ dialogo: null, camadaAtiva: 'montagem', nivel: 'basico' });
});

describe('desfazer a troca de modelo do móvel', () => {
  it('cadeira: trocar para o modelo com braços e desfazer devolve o modelo e os mesmos parâmetros', () => {
    expect(estado().tipoId).toBe('cadeira_jantar');
    expect(estado().familia().tipoPadrao).toBe('cadeira_jantar');
    expect(resolucaoCorrente().env.L).toBe(450);
    expect(resolucaoCorrente().env.P).toBe(460);
    expect(resolucaoCorrente().pecas).toHaveLength(16);

    const htmlInicial = renderToStaticMarkup(createElement(FamiliaOpcoesMovel));
    expect(htmlInicial).toContain('Modelo do móvel');
    expect(htmlInicial).toContain('Cadeira com braços');

    estado().escolherModelo('cadeira_bracos');
    expect(estado().tipoId).toBe('cadeira_bracos');
    expect(estado().familia().tipoPadrao).toBe('cadeira_bracos');
    expect(estado().historico.rotuloDesfazer).toBe('Modelo do móvel');
    expect(resolucaoCorrente().env.L).toBe(580);
    expect(resolucaoCorrente().env.P).toBe(540);

    expect(estado().desfazer()).toBe(true);
    expect(estado().tipoId).toBe('cadeira_jantar');
    expect(estado().familia().tipoPadrao).toBe('cadeira_jantar');
    expect(resolucaoCorrente().env.L).toBe(450);
    expect(resolucaoCorrente().env.P).toBe(460);
    expect(resolucaoCorrente().pecas).toHaveLength(16);
    expect(resolucaoCorrente().erros).toEqual([]);

    expect(estado().refazer()).toBe(true);
    expect(estado().tipoId).toBe('cadeira_bracos');
    expect(estado().familia().tipoPadrao).toBe('cadeira_bracos');
    expect(resolucaoCorrente().env.L).toBe(580);
  });
});
