/**
 * Testes da ponte de Componentes opcionais (`G-ia-denoise`), UI no painel Render e cobertura
 * completa de i18n nos 7 idiomas (`pt`, `en`, `es`, `de`, `fr`, `it`, `pl`).
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PROJECT_RENDER_QUALITY,
  DEFAULT_RENDER_EDGES,
  DEFAULT_RENDER_IDLE_REFINEMENT,
  DEFAULT_RENDER_OUTPUT,
  DEFAULT_RENDER_SHARPNESS,
  RENDER_DESKTOP_LIMITS,
} from '@hestia/model';
import { t, useI18n, type Dict } from './i18n.ts';
import type { Lang } from './i18n/tipos.ts';
import {
  DEFAULT_FFMPEG_STATUS,
  DEFAULT_OIDN_STATUS,
  formatComponentMb,
  normalizeOidnStatus,
  useOptionalComponents,
} from './optionalComponents.ts';
import { OptionalComponentsDialog } from '../ui/dialogs/OptionalComponentsDialog.tsx';
import { DEFAULT_PANEL_SESSION, QualitySection } from '../ui/render/panel/QualitySection.tsx';
import { OutputSection } from '../ui/render/panel/OutputSection.tsx';

const LANGS: readonly Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];

const COMP_KEYS: ReadonlyArray<keyof Dict> = [
  'shc_file_optional_components',
  'shc_file_optional_components_open',
  'comp_title',
  'comp_sub',
  'comp_oidn_name',
  'comp_oidn_desc',
  'comp_oidn_downloading',
  'comp_oidn_verifying',
  'comp_oidn_extracting',
  'comp_oidn_installed',
  'comp_oidn_not_installed',
  'comp_ffmpeg_name',
  'comp_ffmpeg_desc',
  'comp_desktop_only',
  'comp_btn_download',
  'comp_btn_cancel',
  'comp_btn_remove',
  'render.quality.aiDenoise.label',
  'render.quality.aiDenoise.hint',
  'render.quality.aiDenoise.notInstalled',
  'render.quality.aiDenoise.installHint',
  'render.undo.aiDenoise',
];

const tauriGlobal = globalThis as {
  __TAURI__?: unknown;
  __TAURI_INTERNALS__?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
};

afterEach(() => {
  delete tauriGlobal.__TAURI__;
  delete tauriGlobal.__TAURI_INTERNALS__;
  useOptionalComponents.setState({
    oidn: { ...DEFAULT_OIDN_STATUS },
    ffmpeg: { ...DEFAULT_FFMPEG_STATUS },
  });
  useI18n.getState().setLang('pt');
});

describe('estado e IPC dos componentes opcionais (OIDN)', () => {
  it('normaliza payload parcial e formata MB no idioma ativo', () => {
    expect(normalizeOidnStatus(undefined)).toEqual(DEFAULT_OIDN_STATUS);
    const parsed = normalizeOidnStatus({
      supported: true,
      installed: true,
      version: '2.3.3',
      percent: 100,
      licensePresent: true,
    });
    expect(parsed.supported).toBe(true);
    expect(parsed.installed).toBe(true);
    expect(parsed.phase).toBe('installed');
    expect(parsed.licensePresent).toBe(true);

    expect(formatComponentMb(120 * 1024 * 1024, 'pt')).toBe('120,0 MB');
    expect(formatComponentMb(120 * 1024 * 1024, 'en')).toBe('120.0 MB');
  });

  it('no ambiente web sem Tauri, refresh devolve supported: false sem erro', async () => {
    const status = await useOptionalComponents.getState().refresh();
    expect(status.supported).toBe(false);
    expect(status.installed).toBe(false);
    expect(useOptionalComponents.getState().oidn.supported).toBe(false);
  });

  it('no desktop chama oidn_component_status/install/cancel/remove via Tauri IPC', async () => {
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === 'oidn_component_status') {
        return { supported: true, installed: false, busy: false, phase: 'idle', sizeEstimateMb: 120 };
      }
      if (cmd === 'oidn_component_install') {
        return {
          supported: true,
          installed: true,
          busy: false,
          phase: 'installed',
          version: '2.3.3',
          percent: 100,
          licensePresent: true,
        };
      }
      if (cmd === 'oidn_component_remove') {
        return { supported: true, installed: false, busy: false, phase: 'idle', percent: 0 };
      }
      return undefined;
    });
    tauriGlobal.__TAURI_INTERNALS__ = { invoke };

    const initial = await useOptionalComponents.getState().refresh();
    expect(initial.supported).toBe(true);
    expect(initial.installed).toBe(false);

    await useOptionalComponents.getState().installOidn('hestia');
    expect(invoke).toHaveBeenCalledWith('oidn_component_install', { source: 'hestia', customUrl: null });
    expect(useOptionalComponents.getState().oidn.installed).toBe(true);

    await useOptionalComponents.getState().cancelOidn();
    expect(invoke).toHaveBeenCalledWith('oidn_component_cancel');

    await useOptionalComponents.getState().removeOidn();
    expect(useOptionalComponents.getState().oidn.installed).toBe(false);
  });

  it('lista e instala também o componente FFmpeg via optional_components_list/install', async () => {
    const invoke = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'optional_components_list') {
        return [
          { id: 'oidn', supported: true, installed: false, busy: false, phase: 'idle', sizeEstimateMb: 120 },
          { id: 'ffmpeg', supported: true, installed: false, busy: false, phase: 'idle', sizeEstimateMb: 35 },
        ];
      }
      if (cmd === 'optional_component_install' && args?.id === 'ffmpeg') {
        return {
          id: 'ffmpeg',
          supported: true,
          installed: true,
          busy: false,
          phase: 'installed',
          version: '7.1',
          percent: 100,
          licensePresent: true,
        };
      }
      return undefined;
    });
    tauriGlobal.__TAURI_INTERNALS__ = { invoke };

    await useOptionalComponents.getState().refresh();
    expect(useOptionalComponents.getState().ffmpeg.supported).toBe(true);
    expect(useOptionalComponents.getState().ffmpeg.installed).toBe(false);

    await useOptionalComponents.getState().installComponent('ffmpeg', 'hestia');
    expect(invoke).toHaveBeenCalledWith('optional_component_install', {
      id: 'ffmpeg',
      source: 'hestia',
      customUrl: null,
    });
    expect(useOptionalComponents.getState().ffmpeg.installed).toBe(true);
  });
});

describe('UI do diálogo e do painel Render para remoção de ruído com IA', () => {
  it('renderiza diálogo Componentes opcionais nos estados não instalado, baixando e instalado', () => {
    useOptionalComponents.setState({
      oidn: { ...DEFAULT_OIDN_STATUS, supported: true, installed: false, phase: 'idle' },
      ffmpeg: { ...DEFAULT_FFMPEG_STATUS, supported: true, installed: false, phase: 'idle' },
    });
    const notInstalled = renderToStaticMarkup(createElement(OptionalComponentsDialog));
    expect(notInstalled).toContain('comp-oidn-download');
    expect(notInstalled).toContain('~120 MB');
    expect(notInstalled).toContain('comp-ffmpeg-download');
    expect(notInstalled).toContain('~35 MB');

    useOptionalComponents.setState({
      oidn: {
        ...DEFAULT_OIDN_STATUS,
        supported: true,
        busy: true,
        phase: 'downloading',
        downloadedBytes: 60 * 1024 * 1024,
        totalBytes: 120 * 1024 * 1024,
        percent: 50,
      },
    });
    const busy = renderToStaticMarkup(createElement(OptionalComponentsDialog));
    expect(busy).toContain('comp-oidn-cancel');
    expect(busy).toContain('60,0 MB / 120,0 MB');

    useOptionalComponents.setState({
      oidn: {
        ...DEFAULT_OIDN_STATUS,
        supported: true,
        installed: true,
        phase: 'installed',
        version: '2.3.3',
        percent: 100,
        licensePresent: true,
      },
    });
    const installed = renderToStaticMarkup(createElement(OptionalComponentsDialog));
    expect(installed).toContain('comp-oidn-remove');
    expect(installed).toContain('v2.3.3');
  });

  it('QualitySection e OutputSection expõem toggle de IA e dica instalável com type="button"', () => {
    const qNotInstalled = renderToStaticMarkup(
      createElement(QualitySection, {
        session: { ...DEFAULT_PANEL_SESSION },
        advanced: true,
        edges: { ...DEFAULT_RENDER_EDGES },
        idleRefinement: { ...DEFAULT_RENDER_IDLE_REFINEMENT },
        sharpness: { ...DEFAULT_RENDER_SHARPNESS },
        aiDenoise: true,
        aiDenoiseInstalled: false,
        onOpenOptionalComponents: vi.fn(),
        onChange: vi.fn(),
        onCommit: vi.fn(),
      }),
    );
    expect(qNotInstalled).toContain('id="rp-ai-denoise"');
    expect(qNotInstalled).toContain('id="rp-ai-denoise-install"');
    expect(qNotInstalled).not.toMatch(/<button(?![^>]*type="button")/);

    const qInstalled = renderToStaticMarkup(
      createElement(QualitySection, {
        session: { ...DEFAULT_PANEL_SESSION },
        advanced: false,
        edges: { ...DEFAULT_RENDER_EDGES },
        idleRefinement: { ...DEFAULT_RENDER_IDLE_REFINEMENT },
        sharpness: { ...DEFAULT_RENDER_SHARPNESS },
        aiDenoise: true,
        aiDenoiseInstalled: true,
        onOpenOptionalComponents: vi.fn(),
        onChange: vi.fn(),
        onCommit: vi.fn(),
      }),
    );
    expect(qInstalled).toContain('id="rp-ai-denoise"');
    expect(qInstalled).not.toContain('id="rp-ai-denoise-install"');

    const outMissing = renderToStaticMarkup(
      createElement(OutputSection, {
        output: { ...DEFAULT_RENDER_OUTPUT },
        capture: DEFAULT_PROJECT_RENDER_QUALITY.capture,
        capabilities: { limits: RENDER_DESKTOP_LIMITS, outputDir: true },
        advanced: true,
        aiDenoiseInstalled: false,
        onOpenOptionalComponents: vi.fn(),
        onCommit: vi.fn(),
      }),
    );
    expect(outMissing).toContain('id="rp-output-ai-denoise-install"');
    expect(outMissing).not.toMatch(/<button(?![^>]*type="button")/);
  });

  it('cobre todas as novas chaves nos 7 idiomas com placeholders compatíveis', () => {
    for (const lang of LANGS) {
      for (const key of COMP_KEYS) {
        const val = t(lang, key, { mb: 120 });
        expect(val).not.toBe(key);
        expect(val.trim().length).toBeGreaterThan(0);
        if (lang !== 'pt' && key.startsWith('render.')) {
          expect(val).not.toBe(t('pt', key, { mb: 120 }));
        }
      }
    }
  });
});
