import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PROJECT_RENDER_QUALITY,
  DEFAULT_RENDER_ATMOSPHERE,
  DEFAULT_RENDER_GRADE,
  DEFAULT_RENDER_GROUND,
  DEFAULT_RENDER_OUTPUT,
  DEFAULT_RENDER_PHOTO,
  DEFAULT_RENDER_SHADOWS,
  RECOMMENDED_RENDER_PHOTO,
  RENDER_DESKTOP_LIMITS,
} from '@hestia/model';
import { t, useI18n } from '../../../editor/i18n.ts';
import type { Lang } from '../../../editor/i18n/tipos.ts';
import { ImageSection, imageSummary } from './ImageSection.tsx';
import { DEFAULT_PANEL_SESSION } from './QualitySection.tsx';
import { DEFAULT_PANEL_UI, RenderPanel, type RenderPanelProps } from './RenderPanel.tsx';
import { changedInProjectSection, photoPatch, sectionResetPatch } from './projectSettings.ts';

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
  ui: { ...DEFAULT_PANEL_UI, openSections: ['image'] },
  onProject: vi.fn(),
  onSession: vi.fn(),
  onPreview: vi.fn(),
  onUi: vi.fn(),
  onResetSection: vi.fn(),
  onResetAll: vi.fn(),
  ...over,
});

describe('seção Imagem do painel Render (G-foto)', () => {
  it('renderiza todos os controles fotográficos e o botão de preset na seção image', () => {
    useI18n.getState().setLang('pt');
    const markup = renderToStaticMarkup(createElement(RenderPanel, panelProps()));
    expect(markup).toContain('data-section="image" data-enabled="true"');
    expect(markup).toContain('rp-photo-preset');
    expect(markup).toContain('rp-photo-local-tonemap');
    expect(markup).toContain('rp-photo-tone-curve');
    expect(markup).toContain('rp-photo-color-look');
    expect(markup).toContain('rp-photo-look-strength');
    expect(markup).toContain('rp-photo-awb');
    expect(markup).toContain('rp-image-temperature');
    expect(markup).toContain('rp-image-vignette');
    expect(markup).toContain('rp-photo-film-grain');
    expect(markup).toContain('rp-photo-chromatic-aberration');
    expect(markup).toContain('rp-photo-lens-flare');
  });

  it('gera patches puros e calcula contagem e reset da seção image', () => {
    expect(photoPatch({ toneCurve: 'agx', localTonemap: 0.5 })).toEqual({
      photo: { toneCurve: 'agx', localTonemap: 0.5 },
    });
    expect(sectionResetPatch('image')).toEqual({ photo: { ...DEFAULT_RENDER_PHOTO } });

    const base = {
      shadows: DEFAULT_RENDER_SHADOWS,
      ground: DEFAULT_RENDER_GROUND,
      atmosphere: DEFAULT_RENDER_ATMOSPHERE,
    };
    expect(changedInProjectSection(base, 'image')).toBe(0);
    expect(changedInProjectSection({ ...base, photo: { ...RECOMMENDED_RENDER_PHOTO } }, 'image')).toBe(8);
  });

  it('renderiza resumo e todas as chaves novas nos 7 idiomas', () => {
    for (const lang of LANGS) {
      useI18n.getState().setLang(lang);
      const summary = imageSummary(RECOMMENDED_RENDER_PHOTO);
      expect(summary).toContain('AgX');
      expect(summary).not.toContain('render.image.');
      expect(t(lang, 'render.section.image')).not.toBe('render.section.image');
      expect(t(lang, 'render.image.toneCurve.agx')).toBe('AgX');
      expect(t(lang, 'render.image.awb.label')).not.toBe('render.image.awb.label');
      expect(t(lang, 'render.image.filmGrain.label')).not.toBe('render.image.filmGrain.label');
    }
    const section = renderToStaticMarkup(
      createElement(ImageSection, {
        photo: { ...DEFAULT_RENDER_PHOTO },
        grade: { ...DEFAULT_RENDER_GRADE },
        onCommit: vi.fn(),
        onPreview: vi.fn(),
      }),
    );
    expect(section).toContain('rp-photo-local-tonemap');
    useI18n.getState().setLang('pt');
  });
});
