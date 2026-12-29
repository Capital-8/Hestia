import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18N, t as traduzir, useI18n, type Lang } from '../../editor/i18n.ts';
import { participacao } from './Contribuidores.tsx';
import { MensagemFalhaLink, SobreDialog } from './SobreDialog.tsx';
import {
  URL_LICENCA,
  abrirLinkSobre,
  destinosPermitidosSobre,
  urlCodigoFonte,
} from '../home/ajuda.ts';
import { abrirEnderecoExterno } from '../../plugins/catalogSubmit.ts';

const estadoInicial = useI18n.getInitialState() as { lang: Lang };
const idioma = (lang: Lang): void => {
  estadoInicial.lang = lang;
  useI18n.setState({ lang });
};

afterEach(() => {
  idioma('pt');
  vi.unstubAllGlobals();
});

const REPO = 'https://github.com/engdennylsonsantos-cloud/Hestia';
const LICENCA = 'https://github.com/engdennylsonsantos-cloud/Hestia/blob/main/LICENSE';

describe('janela "Sobre o Hestia": licença e código-fonte', () => {
  it('mostra a licença, o texto curto e os dois botões na janela real', () => {
    idioma('pt');
    const html = renderToStaticMarkup(createElement(SobreDialog));
    expect(html).toContain('Licença: AGPL-3.0-or-later');
    expect(html).toContain('Software livre e gratuito. Seus projetos são seus.');
    expect(html).toContain('Código-fonte');
    expect(html).toContain('Ver licença');
    expect(html).toContain('kit-janela');
    expect(html).not.toMatch(/style=/);
  });

  it('lista os contribuidores com quantidade e participação, da maior para a menor', () => {
    idioma('pt');
    const html = renderToStaticMarkup(createElement(SobreDialog));
    expect(html).toContain('Contribuidores');
    expect(html).toContain('Eng Dennylson Santos');
    expect(html).toContain('Ver no GitHub');
    const partes = participacao([
      { nome: 'B', usuario: 'b', contribuicoes: 1 },
      { nome: 'A', usuario: 'a', contribuicoes: 3 },
    ]);
    expect(partes.map((p) => [p.nome, p.parte])).toEqual([['A', 0.75], ['B', 0.25]]);
    expect(participacao([{ nome: 'A', usuario: 'a', contribuicoes: 0 }])[0]!.parte).toBe(0);
  });

  it('endereço do código usa a etiqueta v<versão> e cai no repositório sem versão', () => {
    expect(urlCodigoFonte('0.3.0')).toBe(`${REPO}/tree/v0.3.0`);
    expect(urlCodigoFonte('1.2.3-rc.1')).toBe(`${REPO}/tree/v1.2.3-rc.1`);
    expect(urlCodigoFonte('')).toBe(REPO);
    expect(urlCodigoFonte('   ')).toBe(REPO);
    expect(URL_LICENCA).toBe(LICENCA);
    expect(destinosPermitidosSobre('0.3.0')).toEqual([
      REPO,
      `${REPO}/tree/v0.3.0`,
      LICENCA,
      `${REPO}/graphs/contributors`,
    ]);
    expect(destinosPermitidosSobre('')).toEqual([REPO, REPO, LICENCA, `${REPO}/graphs/contributors`]);
  });

  it('abre repositório, etiqueta e licença pelo abridor existente e recusa endereço fora da lista', async () => {
    const open = vi.fn(() => ({}));
    vi.stubGlobal('window', { open });
    vi.stubGlobal('__TAURI_INTERNALS__', undefined);
    vi.stubGlobal('__TAURI__', undefined);
    expect(await abrirLinkSobre(`${REPO}/tree/v0.3.0`, '0.3.0')).toEqual({ ok: true, url: `${REPO}/tree/v0.3.0` });
    expect(await abrirLinkSobre(LICENCA, '0.3.0')).toEqual({ ok: true, url: LICENCA });
    expect(await abrirLinkSobre(REPO, '')).toEqual({ ok: true, url: REPO });
    expect(open).toHaveBeenCalledTimes(3);
    expect(open).toHaveBeenNthCalledWith(1, `${REPO}/tree/v0.3.0`, '_blank', 'noopener,noreferrer');
    expect(open).toHaveBeenNthCalledWith(2, LICENCA, '_blank', 'noopener,noreferrer');
    expect(open).toHaveBeenNthCalledWith(3, REPO, '_blank', 'noopener,noreferrer');
    expect(await abrirEnderecoExterno('https://exemplo.invalid/Hestia', destinosPermitidosSobre('0.3.0'))).toBe(false);
    expect(open).toHaveBeenCalledTimes(3);
  });

  it('falha ao abrir devolve o endereço e a janela o mostra para copiar', async () => {
    const abrir = vi.fn(async (_url: string, _permitidos: readonly string[]) => false);
    const r = await abrirLinkSobre(`${REPO}/tree/v0.3.0`, '0.3.0', abrir);
    expect(r).toEqual({ ok: false, url: `${REPO}/tree/v0.3.0` });
    expect(abrir).toHaveBeenCalledWith(`${REPO}/tree/v0.3.0`, [
      REPO,
      `${REPO}/tree/v0.3.0`,
      LICENCA,
      `${REPO}/graphs/contributors`,
    ]);
    const html = renderToStaticMarkup(createElement(MensagemFalhaLink, { url: r.url }));
    expect(html).toContain('role="alert"');
    expect(html).toContain('Não foi possível abrir o endereço');
    expect(html).toContain(`${REPO}/tree/v0.3.0`);
    expect(html).toContain('class="sobre-url"');
  });

  it('a permissão nativa do app instalado aceita os mesmos endereços oficiais', () => {
    const lib = readFileSync(new URL('../../../../../desktop/src-tauri/src/lib.rs', import.meta.url), 'utf8');
    expect(lib).toContain('"https://github.com/engdennylsonsantos-cloud/Hestia"');
    expect(lib).toContain('"https://github.com/engdennylsonsantos-cloud/Hestia/blob/main/LICENSE"');
    expect(lib).toContain('"https://github.com/engdennylsonsantos-cloud/Hestia/tree/v"');
    expect(lib).toContain('"https://github.com/engdennylsonsantos-cloud/Hestia/graphs/contributors"');
    expect(lib).toContain('|| url == URL_CONTRIBUIDORES_HESTIA');
  });

  it('textos novos existem e mudam de verdade nos sete idiomas', () => {
    const idiomas = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
    const chaves = [
      'dlm_about_license',
      'dlm_about_license_free',
      'dlm_about_source',
      'dlm_about_view_license',
      'dlm_about_link_failed',
      'dlm_about_contributors',
      'dlm_about_contributors_hint',
      'dlm_about_contributors_link',
    ] as const;
    for (const lang of idiomas) {
      idioma(lang);
      const dic = I18N[lang] as unknown as Record<string, string | undefined>;
      for (const chave of chaves) {
        expect(dic[chave]?.trim(), `${lang}.${chave}`).toBeTruthy();
        if (lang !== 'pt') expect(dic[chave], `${lang}.${chave}`).not.toBe(I18N.pt[chave]);
      }
      const tLang = (chave: (typeof chaves)[number], args?: Record<string, string>): string => traduzir(lang, chave, args);
      const html = renderToStaticMarkup(createElement(SobreDialog));
      expect(html, lang).toContain(tLang('dlm_about_license', { license: 'AGPL-3.0-or-later' }));
      expect(html, lang).toContain(tLang('dlm_about_license_free'));
      expect(html, lang).toContain(tLang('dlm_about_source'));
      expect(html, lang).toContain(tLang('dlm_about_view_license'));
      expect(html, lang).not.toContain('undefined');
      const escaparHtml = (s: string): string =>
        s.replace(/&/g, '&amp;').replace(/'/g, '&#x27;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const falha = renderToStaticMarkup(createElement(MensagemFalhaLink, { url: LICENCA }));
      expect(falha, lang).toContain(escaparHtml(tLang('dlm_about_link_failed')));
      expect(falha, lang).toContain(LICENCA);
    }
  });
});
