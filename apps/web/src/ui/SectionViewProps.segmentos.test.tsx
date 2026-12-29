import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, type SectionView } from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { I18N, useI18n } from '../editor/i18n.ts';
import { SectionViewProps } from './SectionViewProps.tsx';

const VIEW: SectionView = {
  id: 'vseg',
  name: 'Corte segmentado',
  kind: 'section',
  a: { x: 0, y: 0 },
  b: { x: 8, y: 0 },
  vertices: [{ x: 4, y: 0 }, { x: 4, y: 3 }],
  depth: 4,
};

describe('propriedades da linha de corte segmentada: trechos editáveis', () => {
  it('lista um campo numérico por trecho, com os comprimentos atuais', () => {
    useI18n.setState({ lang: 'pt' });
    const store = new ProjectStore(createEmptyProject('pt'));
    store.exec({ type: 'addView', view: VIEW });
    editor.load(store.project, 'teste.hestia.json');
    const html = renderToStaticMarkup(createElement(SectionViewProps, { view: VIEW }));
    expect(html).toContain('Trecho 1');
    expect(html).toContain('Trecho 2');
    expect(html).toContain('Trecho 3');
    expect(html).toContain('id="sv-seg-0"');
    expect(html).toContain('id="sv-seg-1"');
    expect(html).toContain('id="sv-seg-2"');
    expect(html).toContain('value="4"');
    expect(html).toContain('value="3"');
    expect(html).toContain('value="5"');
  });

  it('os rótulos de trecho existem nos sete idiomas', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      expect((I18N[lang] as Record<string, string>).prb_fld_segment?.trim(), lang).toBeTruthy();
    }
  });
});
