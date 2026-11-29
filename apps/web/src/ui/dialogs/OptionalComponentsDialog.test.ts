import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_FFMPEG_STATUS,
  DEFAULT_OIDN_STATUS,
  chaveErroComponenteOpcional,
  useOptionalComponents,
} from '../../editor/optionalComponents.ts';
import { DICTIONARIES, useI18n, type Lang } from '../../editor/i18n.ts';
import { OptionalComponentsDialog } from './OptionalComponentsDialog.tsx';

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

  it('exibe mensagem amigável para HTTP 404 nos 7 idiomas e botão Instalar de arquivo…', () => {
    useOptionalComponents.setState({
      oidn: {
        ...DEFAULT_OIDN_STATUS,
        supported: true,
        phase: 'error',
        error: 'servidor devolveu HTTP 404 Not Found',
      },
      ffmpeg: { ...DEFAULT_FFMPEG_STATUS, supported: true },
    });

    const langs: Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];
    for (const lang of langs) {
      useI18n.setState({ lang });
      const html = renderToStaticMarkup(createElement(OptionalComponentsDialog));
      expect(html).not.toContain('HTTP');
      expect(html).not.toContain('404');
      expect(html).toContain(DICTIONARIES[lang].comp_err_unavailable);
      expect(html).toContain(DICTIONARIES[lang].comp_btn_install_file);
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
