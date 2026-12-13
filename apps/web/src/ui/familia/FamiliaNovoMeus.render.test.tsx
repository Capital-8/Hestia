import { createRequire } from 'node:module';
import type React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { useI18n, type Lang } from '../../editor/i18n.ts';
import { FaixaMeusModelos } from './FamiliaNovoMeus.tsx';

/*
 * Faixa de exportar/importar "Meus modelos" na tela inicial do criador: dois botões do kit, o seletor de arquivo escondido
 * (só JSON) e a mensagem de retorno. Renderizada no servidor, sem tocar em armazenamento real.
 */

vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  const vivo = ((subscribe: never, getSnapshot: never) => real.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)) as typeof real.useSyncExternalStore;
  return { ...real, useSyncExternalStore: vivo, default: { ...real, useSyncExternalStore: vivo } };
});

const reactReal = createRequire(import.meta.url)('react') as typeof React;
const original = reactReal.useSyncExternalStore;
let lang0: Lang;

beforeAll(() => {
  reactReal.useSyncExternalStore = ((subscribe: never, getSnapshot: never) => original(subscribe, getSnapshot, getSnapshot)) as typeof React.useSyncExternalStore;
  lang0 = useI18n.getState().lang;
});

afterAll(() => {
  reactReal.useSyncExternalStore = original;
  useI18n.setState({ lang: lang0 });
});

describe('faixa de "Meus modelos"', () => {
  const html = renderToStaticMarkup(createElement(FaixaMeusModelos, { aviso: null, aoExportar: () => undefined, aoImportar: () => undefined }));

  it('traz exportar e importar em botões do kit', () => {
    expect(html).toContain('Exportar meus modelos');
    expect(html).toContain('Importar modelos');
    expect(html.match(/class="btn"/g)?.length).toBe(2);
  });

  it('o seletor de arquivo aceita só JSON e fica escondido', () => {
    expect(html).toContain('type="file"');
    expect(html).toContain('accept=".json,application/json"');
    expect(html).toContain('hidden');
  });

  it('sem controles nativos fora do kit', () => {
    expect(html).not.toContain('type="number"');
    expect(html).not.toContain('type="checkbox"');
    expect(html).not.toContain('<select');
  });

  it('erro aparece como alerta do kit; sucesso como status', () => {
    const erro = renderToStaticMarkup(createElement(FaixaMeusModelos, { aviso: { texto: 'Arquivo inválido', erro: true }, aoExportar: () => undefined, aoImportar: () => undefined }));
    expect(erro).toContain('kit-aviso erro');
    expect(erro).toContain('role="alert"');
    expect(erro).toContain('Arquivo inválido');
    const ok = renderToStaticMarkup(createElement(FaixaMeusModelos, { aviso: { texto: '1 modelo(s) guardado(s) em Meus modelos.', erro: false }, aoExportar: () => undefined, aoImportar: () => undefined }));
    expect(ok).toContain('kit-aviso info');
    expect(ok).toContain('role="status"');
  });
});
