import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ProjectStore, createEmptyProject, makeBeam, makeColumn } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { rotuloDasMarcas } from '../../editor/detalhamentoNavegador.ts';
import { VaosApoiosPanel } from './VaosApoiosPanel.tsx';

let idioma: 'pt' | 'en' = 'pt';
vi.mock('../../editor/controller.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../editor/controller.ts')>();
  return { ...actual, useProject: () => actual.editor.project };
});
vi.mock('../../editor/i18n.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../editor/i18n.ts')>();
  return { ...actual, useT: () => ({ t: (key: Parameters<typeof actual.t>[1], args?: Record<string, string | number>) => actual.t(idioma, key, args), lang: idioma }) };
});

function viga(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Vãos e apoios'));
  for (const [id, x] of [['c0', 0], ['c1', 4.6], ['c2', 10]] as const) {
    s.exec({ type: 'addColumn', column: makeColumn({ id, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x, y: 0 }, height: 3, marca: id.toUpperCase() }) });
  }
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, marca: 'V1' }) });
  return s;
}

describe('VaosApoiosPanel: separador decimal do idioma', () => {
  it('4,60 m e 12,5 em português; 4.60 m e 12.5 em inglês', () => {
    const s = viga();
    editor.load(s.project, 'vaos-apoios.hestia.json');
    idioma = 'pt';
    const pt = renderToStaticMarkup(createElement(VaosApoiosPanel, { beamId: 'v1', onMudou: () => undefined }));
    expect(pt).toContain('4,60 m');
    expect(pt).toContain('12,5');
    expect(pt).not.toContain('4.60 m');
    idioma = 'en';
    const en = renderToStaticMarkup(createElement(VaosApoiosPanel, { beamId: 'v1', onMudou: () => undefined }));
    expect(en).toContain('4.60 m');
    expect(en).toContain('12.5');
    expect(en).not.toContain('4,60 m');
  });

  it('marcas agrupadas no painel saem em ordem natural', () => {
    expect(rotuloDasMarcas(['S3', 'S1', 'S6', 'S7', 'S8', 'S9'])).toBe('S1=S3=…=S9');
    expect(rotuloDasMarcas(['B3', 'B1', 'B2'])).toBe('B1=B2=B3');
  });
});
