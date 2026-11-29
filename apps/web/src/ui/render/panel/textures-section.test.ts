import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PROJECT_RENDER_QUALITY,
  DEFAULT_RENDER_ATMOSPHERE,
  DEFAULT_RENDER_GROUND,
  DEFAULT_RENDER_OUTPUT,
  DEFAULT_RENDER_SHADOWS,
  DEFAULT_RENDER_TEXTURES,
  RENDER_DESKTOP_LIMITS,
} from '@hestia/model';
import { DEFAULT_PANEL_SESSION } from './QualitySection.tsx';
import { DEFAULT_PANEL_UI, RenderPanel, type RenderPanelProps } from './RenderPanel.tsx';
import { changedInProjectSection, qualityTexturesPatch, sectionResetPatch, texturesPatch } from './projectSettings.ts';
import { TexturesSection, texturesSummary } from './TexturesSection.tsx';
import { t, useI18n } from '../../../editor/i18n.ts';
import type { Lang } from '../../../editor/i18n/tipos.ts';
import { TabAparencia } from '../../dialogs/materials/TabAparencia.tsx';
import type { Material } from '@hestia/model';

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
  ui: { ...DEFAULT_PANEL_UI, advanced: true, activeTab: 'quality', openSections: ['textures'] },
  onProject: vi.fn(),
  onSession: vi.fn(),
  onPreview: vi.fn(),
  onUi: vi.fn(),
  onResetSection: vi.fn(),
  onResetAll: vi.fn(),
  ...over,
});

describe('aba Texturas do painel Render e variação no material', () => {
  it('libera a seção textures habilitada no painel e renderiza qualidade, relevo e anti-repetição', () => {
    useI18n.getState().setLang('pt');
    const markup = renderToStaticMarkup(createElement(RenderPanel, panelProps()));
    expect(markup).toContain('data-section="textures" data-enabled="true"');
    expect(markup).toContain('rp-textures-quality');
    expect(markup).toContain('rp-textures-normal');
    expect(markup).toContain('rp-textures-antitiling');
    expect(markup).not.toContain('data-section="textures" data-enabled="false"');
  });

  it('gera patches puros para quality.textures, textures.normalStrength e textures.antiTiling', () => {
    expect(qualityTexturesPatch('4k')).toEqual({ quality: { textures: '4k' } });
    expect(texturesPatch({ normalStrength: 1.5 })).toEqual({ textures: { normalStrength: 1.5 } });
    expect(texturesPatch({ antiTiling: true })).toEqual({ textures: { antiTiling: true } });
    expect(sectionResetPatch('textures')).toEqual({
      quality: { textures: DEFAULT_PROJECT_RENDER_QUALITY.textures },
      textures: { ...DEFAULT_RENDER_TEXTURES },
    });
  });

  it('conta corretamente alterações na seção textures para confirmação de reset', () => {
    const base = {
      shadows: DEFAULT_RENDER_SHADOWS,
      ground: DEFAULT_RENDER_GROUND,
      atmosphere: DEFAULT_RENDER_ATMOSPHERE,
      quality: { textures: 'auto' as const },
      textures: { ...DEFAULT_RENDER_TEXTURES },
    };
    expect(changedInProjectSection(base, 'textures')).toBe(0);
    expect(
      changedInProjectSection(
        { ...base, quality: { textures: '4k' }, textures: { normalStrength: 1.5, antiTiling: true } },
        'textures',
      ),
    ).toBe(3);
  });

  it('mantém resumo e textos traduzidos nos 7 idiomas sem retornar a chave literal', () => {
    for (const lang of LANGS) {
      useI18n.getState().setLang(lang);
      const summary = texturesSummary('2k', { normalStrength: 1.25, antiTiling: true });
      expect(summary).toContain('2K');
      expect(summary).not.toContain('render.textures.');
      expect(t(lang, 'dlt_mat_tex_scale')).not.toBe('dlt_mat_tex_scale');
      expect(t(lang, 'dlt_mat_tex_rotation')).not.toBe('dlt_mat_tex_rotation');
      expect(t(lang, 'dlt_mat_tex_variation')).not.toBe('dlt_mat_tex_variation');
    }
    useI18n.getState().setLang('pt');
  });

  it('expõe escala, rotação e variação na TabAparencia quando o material possui textura', () => {
    const onCommit = vi.fn();
    const onPreview = vi.fn();
    const texSection = renderToStaticMarkup(
      createElement(TexturesSection, {
        textureQuality: 'auto',
        textures: { ...DEFAULT_RENDER_TEXTURES },
        onCommit,
        onPreview,
      }),
    );
    expect(texSection).toContain('rp-textures-quality');

    const materialComTex: Material = {
      id: 'mat_t',
      name: 'Teste',
      color: '#cccccc',
      hatch: 'solid',
      gloss: 0.5,
      opacity: 1,
      cost: 0,
      unit: 'm2',
      aparencia: {
        textura: {
          imagemId: 'basica:Concrete034',
          escalaMetros: 2,
          rotacao: 15,
          deslocamento: [0, 0],
          repetir: true,
          variacao: true,
        },
      },
    };
    const markupComTex = renderToStaticMarkup(createElement(TabAparencia, { m: materialComTex, editar: vi.fn() }));
    expect(markupComTex).toContain('mat-ap-tex-escala');
    expect(markupComTex).toContain('mat-ap-tex-rot');
    expect(markupComTex).toContain('mat-ap-tex-var');
    expect(markupComTex).toContain('checked=""');

    const materialSemTex: Material = { ...materialComTex, aparencia: undefined };
    const markupSemTex = renderToStaticMarkup(createElement(TabAparencia, { m: materialSemTex, editar: vi.fn() }));
    expect(markupSemTex).not.toContain('mat-ap-tex-var');
    expect(markupSemTex).toContain(t('pt', 'dlt_mat_texture_soon'));
  });
});
