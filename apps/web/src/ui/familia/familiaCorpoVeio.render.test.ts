import { createRequire } from 'node:module';
import type React from 'react';
import { editarCorpo, exportarFamilias, familiaDaBiblioteca, lerArquivo, serializar, type Familia } from '@hestia/model';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { executarCorpo, selecionarCorpo } from './familiaCorpo.ts';
import { FamiliaCorpoPainel } from './FamiliaCorpoPainel.tsx';
import { useFamilia } from './familiaStore.ts';

/* O veio do corpo aparece no painel, muda por edição desfazível e volta igual do arquivo. */

// O React no servidor lê o estado inicial da loja; o teste precisa do estado de agora.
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
afterAll(() => { reactReal.useSyncExternalStore = original; });

const abrir = (id: string): Familia => {
  const familia = familiaDaBiblioteca(id);
  if (familia === undefined) throw new Error(id);
  useFamilia.getState().novaFamilia(structuredClone(familia));
  useFamilia.setState({ nivel: 'avancado' });
  return useFamilia.getState().familia();
};
const veio = (id: string): string | undefined => useFamilia.getState().familia().corpos?.find((c) => c.id === id)?.variarVeio;
const escolhido = (corpoId: string): string => {
  const html = renderToStaticMarkup(createElement(FamiliaCorpoPainel, { corpoId }));
  const inicio = html.indexOf(`fcn-${corpoId}-veio`);
  expect(inicio).toBeGreaterThan(-1);
  return html.slice(inicio, inicio + 1500);
};

describe('veio da madeira no painel do corpo', () => {
  it('mostra o veio girado da perna da mesa e o padrão num corpo sem veio próprio', () => {
    const f = abrir('fam_mesa');
    const comVeio = f.corpos?.find((c) => c.variarVeio === 'cruzado');
    const semVeio = f.corpos?.find((c) => c.variarVeio === undefined);
    if (comVeio === undefined || semVeio === undefined) throw new Error('a mesa precisa ter os dois casos');
    expect(escolhido(comVeio.id)).toContain('Girado (90°)');
    expect(escolhido(semVeio.id)).toContain('Do material');
  });

  it('troca, desfaz, limpa e salva sem perder', () => {
    const f = abrir('fam_cadeira');
    const id = f.corpos?.find((c) => c.variarVeio === 'cruzado')?.id ?? '';
    selecionarCorpo(id);
    expect(executarCorpo('Mudar o veio', (x) => editarCorpo(x, id, { variarVeio: 'tabuas' }))).toBeNull();
    expect(veio(id)).toBe('tabuas');
    const lida = lerArquivo(serializar(exportarFamilias([useFamilia.getState().familia()]))).familias[0];
    expect(lida?.corpos?.find((c) => c.id === id)?.variarVeio).toBe('tabuas');
    useFamilia.getState().desfazer();
    expect(veio(id)).toBe('cruzado');
    expect(executarCorpo('Mudar o veio', (x) => editarCorpo(x, id, { variarVeio: undefined }))).toBeNull();
    expect(veio(id)).toBeUndefined();
  });
});
