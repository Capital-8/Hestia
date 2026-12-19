import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { useI18n } from '../editor/i18n.ts';
import { erroSuplementoAtual, fecharErroSuplemento, mostrarErroSuplemento } from '../plugins/supErrors.ts';
import { PluginErrorToast } from './PluginErrorToast.tsx';

afterEach(() => {
  fecharErroSuplemento();
  useI18n.setState({ lang: 'pt' });
});

describe('aviso completo de erro de suplemento', () => {
  it('mostra o nome e o motivo inteiro num aviso do kit, com fechamento', () => {
    useI18n.setState({ lang: 'pt' });
    mostrarErroSuplemento('Relatório HTML', 'sem espaço em disco ao gravar o arquivo');
    const html = renderToStaticMarkup(createElement(PluginErrorToast));
    expect(html).toContain('sup-toast');
    expect(html).toContain('role="alert"');
    expect(html).toContain('O suplemento &quot;Relatório HTML&quot; falhou');
    expect(html).toContain('sem espaço em disco ao gravar o arquivo');
    expect(html).toContain('Fechar aviso');
    expect(html).toMatch(/<svg/);
    fecharErroSuplemento();
    expect(erroSuplementoAtual()).toBeNull();
    expect(renderToStaticMarkup(createElement(PluginErrorToast))).toBe('');
  });

  it('traduz o título e o fechamento nos 7 idiomas', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      useI18n.setState({ lang });
      mostrarErroSuplemento('Exemplo', 'motivo completo');
      const html = renderToStaticMarkup(createElement(PluginErrorToast));
      expect(html, lang).toContain('motivo completo');
      expect(html, lang).not.toContain('sup_notice_');
      fecharErroSuplemento();
    }
  });
});
