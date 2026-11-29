import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PROJECT_RENDER_QUALITY,
  DEFAULT_RENDER_ATMOSPHERE,
  DEFAULT_RENDER_GROUND,
  DEFAULT_RENDER_LAMP_LIGHTING,
  DEFAULT_RENDER_LIGHTING,
  DEFAULT_RENDER_OUTPUT,
  DEFAULT_RENDER_SHADOWS,
  RENDER_DESKTOP_LIMITS,
} from '@hestia/model';
import { DEFAULT_PANEL_SESSION } from './QualitySection.tsx';
import { DEFAULT_PANEL_UI, RenderPanel, type RenderPanelProps } from './RenderPanel.tsx';
import { LightingSection } from './LightingSection.tsx';
import { changedInProjectSection, lightingPatch, sectionResetPatch } from './projectSettings.ts';
import { t, useI18n } from '../../../editor/i18n.ts';
import type { Lang } from '../../../editor/i18n/tipos.ts';

const LANGS: readonly Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];

const panelProps = (over: Partial<RenderPanelProps> = {}): RenderPanelProps => ({
  render: {
    output: { ...DEFAULT_RENDER_OUTPUT },
    quality: { ...DEFAULT_PROJECT_RENDER_QUALITY },
    shadows: { ...DEFAULT_RENDER_SHADOWS },
    ground: { ...DEFAULT_RENDER_GROUND },
    atmosphere: { ...DEFAULT_RENDER_ATMOSPHERE },
  },
  session: { ...DEFAULT_PANEL_SESSION },
  status: { state: 'preview', backend: 'ready', message: '1080p · 60 fps' },
  capabilities: { limits: RENDER_DESKTOP_LIMITS, outputDir: true },
  ui: { ...DEFAULT_PANEL_UI, activeTab: 'lighting', openSections: ['lighting'] },
  onProject: vi.fn(),
  onSession: vi.fn(),
  onPreview: vi.fn(),
  onUi: vi.fn(),
  onResetSection: vi.fn(),
  onResetAll: vi.fn(),
  ...over,
});

describe('aba Iluminação — brilho das lâmpadas visíveis e halo', () => {
  it('renderiza os campos brilho das lâmpadas e halo na seção LightingSection', () => {
    useI18n.getState().setLang('pt');
    const markup = renderToStaticMarkup(createElement(RenderPanel, panelProps()));
    expect(markup).toContain('rp-lighting-lamp-brightness');
    expect(markup).toContain('rp-lighting-lamp-halo');

    const section = renderToStaticMarkup(
      createElement(LightingSection, {
        lighting: { ...DEFAULT_RENDER_LIGHTING, lampBrightness: 2.2, lampHalo: 1.5 },
        onCommit: vi.fn(),
      }),
    );
    expect(section).toContain('rp-lighting-lamp-brightness');
    expect(section).toContain('rp-lighting-lamp-halo');
  });

  it('conta alterações e gera reset de lampBrightness e lampHalo', () => {
    const base = {
      shadows: DEFAULT_RENDER_SHADOWS,
      ground: DEFAULT_RENDER_GROUND,
      atmosphere: DEFAULT_RENDER_ATMOSPHERE,
    };
    expect(changedInProjectSection(base, 'lighting')).toBe(0);
    expect(changedInProjectSection({ ...base, lighting: { ...DEFAULT_RENDER_LIGHTING } }, 'lighting')).toBe(0);
    expect(
      changedInProjectSection({ ...base, lighting: { ...DEFAULT_RENDER_LIGHTING, lampBrightness: 2, lampHalo: 0 } }, 'lighting'),
    ).toBe(2);
    expect(lightingPatch({ lampBrightness: 1.5 })).toEqual({ lighting: { lampBrightness: 1.5 } });
    expect(sectionResetPatch('lighting')).toEqual({
      lighting: { ...DEFAULT_RENDER_LIGHTING, ...DEFAULT_RENDER_LAMP_LIGHTING },
    });
  });

  it('traduz rótulos de brilho e halo nos 7 idiomas', () => {
    for (const lang of LANGS) {
      expect(t(lang, 'render.lighting.lampBrightness')).not.toBe('render.lighting.lampBrightness');
      expect(t(lang, 'render.lighting.lampHalo')).not.toBe('render.lighting.lampHalo');
    }
  });
});
