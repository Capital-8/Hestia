import { createRequire } from 'node:module';
import type React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { criarFamiliaCaixaria } from '@hestia/model';
import { useI18n, type Lang } from '../../editor/i18n.ts';
import { FamiliaExportar } from './FamiliaExportar.tsx';
import { FamilyEditor } from './FamilyEditor.tsx';
import { useFamilia } from './familiaStore.ts';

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

beforeEach(() => {
  useI18n.setState({ lang: 'pt' });
  useFamilia.getState().novaFamilia(criarFamiliaCaixaria({ id: 'fam_exp_ui', nome: 'Armário UI', L: 800, A: 720, P: 560 }));
  useFamilia.getState().set({ aberta: true, escolhendoTipo: false, dialogo: 'exportar' });
});

describe('diálogo de exportação do móvel', () => {
  it('abre na janela do kit com formato, nome, escala/unidade e estofados congelados', () => {
    const html = renderToStaticMarkup(createElement(FamiliaExportar));
    expect(html.match(/kit-janela/g)?.length).toBe(1);
    expect(html).toContain('Exportar móvel');
    for (const texto of ['Formato', 'GLB (malha e materiais)', 'OBJ + MTL (grupos por peça)', 'IFC (mobiliário com peças)', 'Nome do arquivo', 'Escala', 'Unidade', 'Metros (m)', 'Milímetros (mm)', 'Incluir estofados congelados', 'Exportar']) {
      expect(html).toContain(texto);
    }
    expect(html).toContain('value="Armário UI"');
  });

  it('usa só controles do kit, sem input number nem checkbox cru', () => {
    const html = renderToStaticMarkup(createElement(FamiliaExportar));
    expect(html).not.toContain('type="number"');
    expect(html).toContain('class="check"'); // Alternar do kit, nunca um checkbox escrito à mão
    const selects = [...html.matchAll(/<select\b[^>]*>/g)].map((m) => m[0]);
    expect(selects.length).toBeGreaterThan(0);
    expect(selects.every((s) => s.includes('kit-lista'))).toBe(true);
  });

  it('o menu do editor mostra "Exportar móvel…" e abre o diálogo', () => {
    useFamilia.getState().set({ dialogo: null });
    const html = renderToStaticMarkup(createElement(FamilyEditor));
    expect(html).toContain('Exportar móvel…');
  });
});
