import { createRequire } from 'node:module';
import type React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { useI18n, type Lang } from '../../editor/i18n.ts';
import { FamiliaNovo } from './FamiliaNovo.tsx';

/*
 * A tela "Novo componente" renderizada no servidor: uma moldura do kit e as três colunas (tipo, modelo, recentes e
 * arquivo). Os dados de navegador (recentes e "Meus modelos") vêm vazios fora do navegador, então o teste não toca em
 * armazenamento real.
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

describe('tela inicial do criador', () => {
  const html = renderToStaticMarkup(createElement(FamiliaNovo));

  it('abre uma janela do kit com as três colunas', () => {
    expect(html).toContain('Novo componente');
    expect(html.match(/kit-janela/g)?.length).toBe(1);
    expect(html.match(/fam-criador-col/g)?.length).toBe(3);
    expect(html).toContain('Começar por tipo');
    expect(html).toContain('Começar de um modelo');
    expect(html).toContain('Recentes e arquivo');
  });

  it('traz os grupos de tipo e as ações de arquivo/3D', () => {
    for (const grupo of ['Marcenaria', 'Estofados', 'Cama e quarto', 'Assentos', 'Mesas', 'Livre']) expect(html).toContain(grupo);
    expect(html).toContain('Abrir arquivo');
    expect(html).toContain('Importar modelo 3D');
    expect(html).toContain('Caixa vazia');
    expect(html).toContain('A partir de modelo 3D');
  });

  it('usa o kit: sem number, sem checkbox e o select da lista é o do kit', () => {
    expect(html).not.toContain('type="number"');
    expect(html).not.toContain('type="checkbox"');
    const selects = [...html.matchAll(/<select\b[^>]*>/g)].map((m) => m[0]);
    expect(selects.every((s) => s.includes('kit-lista'))).toBe(true);
  });
});
