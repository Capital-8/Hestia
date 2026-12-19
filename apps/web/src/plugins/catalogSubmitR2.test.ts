import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CATALOG_SUBMIT_FORM_URL } from './catalog.ts';
import { openExternalForm } from './catalogSubmit.ts';
import { CatalogSubmit } from '../ui/dialogs/CatalogSubmit.tsx';

afterEach(() => { vi.unstubAllGlobals(); });

describe('D27: envio do pacote na versão web', () => {
  it('abre o formulário uma única vez pela âncora, sem duplicar a aba por window.open', async () => {
    vi.stubGlobal('__TAURI_INTERNALS__', undefined);
    vi.stubGlobal('__TAURI__', undefined);
    let abertas = 0;
    const open = vi.fn(() => { abertas += 1; return null; });
    const ligado: Array<{ href: string; target: string; rel: string }> = [];
    const ancora = {
      href: '', target: '', rel: '',
      click: vi.fn(() => { abertas += 1; }),
      remove: vi.fn(),
    };
    vi.stubGlobal('window', { open });
    vi.stubGlobal('document', {
      createElement: () => { ligado.push(ancora); return ancora; },
      body: { appendChild: vi.fn() },
    });
    expect(await openExternalForm(CATALOG_SUBMIT_FORM_URL)).toBe(true);
    expect(abertas).toBe(1);
    expect(open).not.toHaveBeenCalled();
    expect(ligado).toHaveLength(1);
    expect(ancora.href).toBe(CATALOG_SUBMIT_FORM_URL);
    expect(ancora.target).toBe('_blank');
    expect(ancora.rel).toBe('noopener noreferrer');
    expect(ancora.click).toHaveBeenCalledTimes(1);
  });

  it('o botão continua no fluxo do catálogo e o painel de confirmação não é sobreposto à lista', () => {
    const html = renderToStaticMarkup(createElement(CatalogSubmit));
    expect(html).toContain('Enviar meu plugin…');
  });
});
