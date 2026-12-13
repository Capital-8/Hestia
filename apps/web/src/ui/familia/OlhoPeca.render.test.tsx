import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { useI18n } from '../../editor/i18n.ts';
import { BotaoOlhoPeca } from './FamiliaPecaOlho.tsx';

/*
 * Ícone de olho da árvore de peças: botão do kit, com rótulo traduzido e estado ligado quando a peça está oculta. É o
 * mesmo Hide do editor: só visualização, por peça. O estado da família fica no teste do store; aqui o botão é puro.
 */

beforeEach(() => {
  useI18n.setState({ lang: 'pt' });
});

describe('olho da árvore de peças', () => {
  it('peça visível mostra o botão de ocultar, com o ícone de olho', () => {
    const html = renderToStaticMarkup(createElement(BotaoOlhoPeca, { oculta: false, aoAlternar: () => undefined }));
    expect(html).toContain('class="ibtn"');
    expect(html).toContain('aria-label="Ocultar peça"');
    expect(html).toContain('title="Ocultar peça"');
    expect(html).not.toContain('class="ibtn on"');
  });

  it('peça oculta mostra o botão de mostrar, ligado, com o ícone de oculto', () => {
    const html = renderToStaticMarkup(createElement(BotaoOlhoPeca, { oculta: true, aoAlternar: () => undefined }));
    expect(html).toContain('class="ibtn on"');
    expect(html).toContain('aria-label="Mostrar peça"');
    expect(html).toContain('aria-pressed="true"');
  });
});
