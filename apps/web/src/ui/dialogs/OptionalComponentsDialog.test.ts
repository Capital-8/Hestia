import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_FFMPEG_STATUS,
  DEFAULT_OIDN_STATUS,
  chaveErroComponenteOpcional,
  useOptionalComponents,
} from '../../editor/optionalComponents.ts';
import { t, useI18n, type Lang } from '../../editor/i18n.ts';
import {
  PT_SHELL_CHROME,
  EN_SHELL_CHROME,
  ES_SHELL_CHROME,
  DE_SHELL_CHROME,
  FR_SHELL_CHROME,
  IT_SHELL_CHROME,
  PL_SHELL_CHROME,
} from '../../editor/i18n/areas/shell-chrome.ts';
import { OptionalComponentsDialog } from './OptionalComponentsDialog.tsx';

const CHROME_BY_LANG = {
  pt: PT_SHELL_CHROME,
  en: EN_SHELL_CHROME,
  es: ES_SHELL_CHROME,
  de: DE_SHELL_CHROME,
  fr: FR_SHELL_CHROME,
  it: IT_SHELL_CHROME,
  pl: PL_SHELL_CHROME,
} as const;

afterEach(() => {
  useI18n.setState({ lang: 'pt' });
  useOptionalComponents.setState({
    oidn: { ...DEFAULT_OIDN_STATUS },
    ffmpeg: { ...DEFAULT_FFMPEG_STATUS },
  });
  delete (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
});

describe('OptionalComponentsDialog (erros amigáveis e instalação local)', () => {
  it('mapeia erros HTTP/técnicos sem nunca exibir 404 ou URL ao usuário', () => {
    expect(chaveErroComponenteOpcional('err:unavailable')).toBe('comp_err_unavailable');
    expect(chaveErroComponenteOpcional('servidor devolveu HTTP 404 Not Found para https://x.test/a.tar.gz')).toBe(
      'comp_err_unavailable',
    );
    expect(chaveErroComponenteOpcional('err:network')).toBe('comp_err_network');
    expect(chaveErroComponenteOpcional('err:checksum')).toBe('comp_err_checksum');
    expect(chaveErroComponenteOpcional('err:archive')).toBe('comp_err_archive');
    expect(chaveErroComponenteOpcional('err:cancelled')).toBe('comp_err_cancelled');
    expect(chaveErroComponenteOpcional('stacktrace interna desconhecida')).toBe('comp_err_generic');
    expect(chaveErroComponenteOpcional(null)).toBeNull();
  });

  it('exibe mensagem amigável para HTTP 404 sem expor código técnico e garante tradução nos 7 idiomas', () => {
    useOptionalComponents.setState({
      oidn: {
        ...DEFAULT_OIDN_STATUS,
        supported: true,
        phase: 'error',
        error: 'servidor devolveu HTTP 404 Not Found',
      },
      ffmpeg: { ...DEFAULT_FFMPEG_STATUS, supported: true },
    });

    const html = renderToStaticMarkup(createElement(OptionalComponentsDialog));
    expect(html).not.toContain('HTTP');
    expect(html).not.toContain('404');
    expect(html).toContain(CHROME_BY_LANG.pt.comp_err_unavailable);
    expect(html).toContain(CHROME_BY_LANG.pt.comp_btn_install_file);

    const langs: Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];
    const keys = [
      'comp_btn_install_file',
      'comp_oidn_win_vcredist',
      'comp_oidn_win_vcredist_link',
      'comp_err_unavailable',
      'comp_err_network',
      'comp_err_checksum',
      'comp_err_archive',
      'comp_err_cancelled',
      'comp_err_generic',
    ] as const;
    expect(html).toContain('https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist');
    expect(html).toContain(CHROME_BY_LANG.pt.comp_oidn_win_vcredist);
    expect(html).toContain(CHROME_BY_LANG.pt.comp_oidn_win_vcredist_link);
    for (const lang of langs) {
      for (const key of keys) {
        const localized = t(lang, key);
        expect(localized).toBe(CHROME_BY_LANG[lang][key]);
        expect(localized.trim().length).toBeGreaterThan(0);
        expect(localized).not.toContain('404');
      }
    }
  });

  it('installComponentFromFile invoca optional_component_install_from_file no Tauri', async () => {
    const invoke = vi.fn(async () => ({
      id: 'oidn',
      supported: true,
      installed: true,
      busy: false,
      version: '2.3.3',
      sizeEstimateMb: 120,
      phase: 'installed',
      downloadedBytes: 0,
      totalBytes: null,
      percent: 100,
      libDir: '/app/components/oidn',
      licensePresent: true,
      error: null,
    }));
    (globalThis as { __TAURI_INTERNALS__?: { invoke: typeof invoke } }).__TAURI_INTERNALS__ = { invoke };

    await useOptionalComponents.getState().installComponentFromFile('oidn', '/tmp/oidn.tar.gz');
    expect(invoke).toHaveBeenCalledWith('optional_component_install_from_file', {
      id: 'oidn',
      path: '/tmp/oidn.tar.gz',
    });
    expect(useOptionalComponents.getState().oidn.installed).toBe(true);
  });
});
