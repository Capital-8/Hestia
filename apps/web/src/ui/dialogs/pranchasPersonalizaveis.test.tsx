import { createRequire } from 'node:module';
import type React from 'react';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneStampTemplate, CLASSIC_STAMP, emptyTitleBlock } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { useI18n, type Lang } from '../../editor/i18n.ts';
import { SheetDialog } from './SheetDialog.tsx';
import { SheetLayoutDialog } from './SheetLayoutDialog.tsx';
import { SheetTemplatesDialog } from './SheetTemplatesDialog.tsx';
import { StampEditorDialog } from './StampEditorDialog.tsx';

/** As três janelas novas e o carimbo no diálogo da prancha seguem o padrão do kit e traduzem em pt/en/es. */
const reactReal = createRequire(import.meta.url)('react') as typeof React;
const useSesOriginal = reactReal.useSyncExternalStore;
let lang0: Lang;

beforeAll(() => {
  reactReal.useSyncExternalStore = ((subscribe: never, getSnapshot: never) => useSesOriginal(subscribe, getSnapshot, getSnapshot)) as typeof React.useSyncExternalStore;
  lang0 = useI18n.getState().lang;
  editor.store.exec({ type: 'upsertStampTemplate', template: cloneStampTemplate(CLASSIC_STAMP, 'stp_ui', 'Meu carimbo') });
  editor.store.exec({
    type: 'addSheet',
    sheet: { id: 'sh_ui', number: 'A-101', name: 'Planta', size: 'A3', orientation: 'landscape', margin: 10, titleBlock: { ...emptyTitleBlock(), project: 'Casa' }, viewports: [{ id: 'v1', view: { kind: 'freeText', text: 'Nota', sizeMm: 3 }, at: { x: 20, y: 20 }, size: { w: 60, h: 20 }, scale: 1, frame: false }] },
  });
});
afterAll(() => {
  reactReal.useSyncExternalStore = useSesOriginal;
  useI18n.setState({ lang: lang0 });
});

const casos: Array<[string, () => ReactElement]> = [
  ['editor de carimbo (novo)', () => createElement(StampEditorDialog, { templateId: '' })],
  ['editor de carimbo (embutido)', () => createElement(StampEditorDialog, { templateId: 'builtin:strip' })],
  ['editor de carimbo (do projeto)', () => createElement(StampEditorDialog, { templateId: 'stp_ui' })],
  ['modelos de prancha', () => createElement(SheetTemplatesDialog, { sheetId: '' })],
  ['modelos de prancha (com prancha)', () => createElement(SheetTemplatesDialog, { sheetId: 'sh_ui' })],
  ['layout livre', () => createElement(SheetLayoutDialog, { sheetId: 'sh_ui' })],
  ['propriedades da prancha', () => createElement(SheetDialog, { sheetId: 'sh_ui' })],
];

const render = (el: () => ReactElement, lang: Lang): string => {
  useI18n.setState({ lang });
  try {
    return renderToStaticMarkup(el());
  } finally {
    useI18n.setState({ lang: 'pt' });
  }
};

describe('janelas de pranchas personalizáveis', () => {
  for (const [nome, el] of casos) {
    for (const lang of ['pt', 'en', 'es'] as const) {
      it(`${nome} (${lang}): uma moldura do kit, sem controles crus nem style inline`, () => {
        const html = render(el, lang);
        expect((html.match(/\bkit-janela\b/g) ?? []).length).toBe(1);
        for (const m of html.matchAll(/\sstyle="([^"]*)"/g)) expect(m[1]!.split(';').filter((d) => d.trim() && !d.trim().startsWith('--'))).toEqual([]);
        expect(html).not.toMatch(/<input\b[^>]*\btype="number"/);
        expect(html).not.toMatch(/<select\b(?![^>]*kit-lista)/);
        expect(html).not.toMatch(/prn29_/);
      });
    }
  }

  it('o editor mostra a prévia, os elementos e as alças no idioma ativo', () => {
    const en = render(casos[2]![1], 'en');
    expect(en).toContain('Title block editor');
    expect(en).toContain('data-el="project"');
    expect(render(casos[2]![1], 'pt')).toContain('Editor de selo');
    expect(render(casos[2]![1], 'es')).toContain('Editor de cajetín');
  });

  it('modelos de prancha listam os embutidos e o rodapé segue o padrão', () => {
    const html = render(casos[4]![1], 'pt');
    for (const nome of ['A3 · selo clássico', 'A2 · faixa inferior', 'A1 · lateral direita', 'A4 retrato · compacto']) expect(html).toContain(nome);
    expect(html).toContain('data-acao="fechar"');
  });
});
