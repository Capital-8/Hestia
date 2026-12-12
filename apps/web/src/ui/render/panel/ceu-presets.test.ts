/**
 * 0.2.9 — predefinições de céu (cúmulos, altocúmulos e cirros em camadas; só CPU).
 *
 * Prova: valores literais de cada predefinição, patch exato, campos opcionais (ausente = céu de sempre,
 * hash antigo intacto), reset de seção que remove as chaves, botões no painel e textos nos sete idiomas.
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PROJECT_RENDER_QUALITY,
  DEFAULT_RENDER_ATMOSPHERE,
  DEFAULT_RENDER_GROUND,
  DEFAULT_RENDER_OUTPUT,
  DEFAULT_RENDER_SHADOWS,
  RENDER_CLOUD_PRESETS,
  RENDER_CLOUD_PRESET_VALUES,
  RENDER_DESKTOP_LIMITS,
} from '@hestia/model';
import { t } from '../../../editor/i18n.ts';
import { DE_RENDER, EN_RENDER, ES_RENDER, FR_RENDER, IT_RENDER, PL_RENDER, PT_RENDER } from '../../../editor/i18n/areas/render.ts';
import { DEFAULT_PANEL_SESSION } from './QualitySection.tsx';
import { DEFAULT_PANEL_UI, RenderPanel, type RenderPanelProps } from './RenderPanel.tsx';
import { cloudPresetPatch, sectionResetPatch } from './projectSettings.ts';

const props = (atmosphere = DEFAULT_RENDER_ATMOSPHERE): RenderPanelProps => ({
  render: {
    output: { ...DEFAULT_RENDER_OUTPUT },
    quality: { ...DEFAULT_PROJECT_RENDER_QUALITY },
    shadows: { ...DEFAULT_RENDER_SHADOWS },
    ground: { ...DEFAULT_RENDER_GROUND },
    atmosphere,
  },
  session: { ...DEFAULT_PANEL_SESSION },
  status: { state: 'preview', backend: 'ready', message: '' },
  capabilities: { limits: RENDER_DESKTOP_LIMITS, outputDir: true },
  ui: { ...DEFAULT_PANEL_UI, advanced: false, activeTab: 'sky', openSections: ['atmosphere'] },
  onProject: vi.fn(),
  onSession: vi.fn(),
  onPreview: vi.fn(),
  onUi: vi.fn(),
  onResetSection: vi.fn(),
  onResetAll: vi.fn(),
});

describe('predefinições de céu (0.2.9)', () => {
  it('as cinco predefinições têm os valores literais combinados', () => {
    expect(RENDER_CLOUD_PRESETS).toEqual(['clear', 'few', 'partly', 'overcast', 'cirrus']);
    expect(RENDER_CLOUD_PRESET_VALUES.clear).toEqual({ density: 0, variety: 0.5, cirrus: 0, altocumulus: 0 });
    expect(RENDER_CLOUD_PRESET_VALUES.few).toEqual({ density: 0.25, variety: 0.45, cirrus: 0.15, altocumulus: 0 });
    expect(RENDER_CLOUD_PRESET_VALUES.partly).toEqual({ density: 0.5, variety: 0.5, cirrus: 0.25, altocumulus: 0.25 });
    expect(RENDER_CLOUD_PRESET_VALUES.overcast).toEqual({ density: 0.93, variety: 0.3, cirrus: 0.1, altocumulus: 0.5 });
    expect(RENDER_CLOUD_PRESET_VALUES.cirrus).toEqual({ density: 0.06, variety: 0.5, cirrus: 0.85, altocumulus: 0.1 });
  });

  it('o patch liga o céu em camadas e grava os valores da predefinição', () => {
    expect(cloudPresetPatch('partly')).toEqual({
      atmosphere: { clouds: { style: 'layered', preset: 'partly', density: 0.5, variety: 0.5, cirrus: 0.25, altocumulus: 0.25 } },
    });
  });

  it('o padrão não tem os campos novos (projetos antigos mantêm o céu de hoje)', () => {
    const clouds = DEFAULT_RENDER_ATMOSPHERE.clouds as unknown as Record<string, unknown>;
    expect('style' in clouds).toBe(false);
    expect('altocumulus' in clouds).toBe(false);
    expect('preset' in clouds).toBe(false);
  });

  it('o reset da seção remove as chaves opcionais (undefined = remover)', () => {
    const patch = sectionResetPatch('atmosphere') as { atmosphere: { clouds: Record<string, unknown> } };
    for (const chave of ['style', 'altocumulus', 'preset']) {
      expect(Object.prototype.hasOwnProperty.call(patch.atmosphere.clouds, chave), chave).toBe(true);
      expect(patch.atmosphere.clouds[chave], chave).toBeUndefined();
    }
  });

  it('o painel mostra um botão por predefinição e marca a escolhida', () => {
    const html = renderToStaticMarkup(createElement(RenderPanel, props()));
    for (const preset of RENDER_CLOUD_PRESETS) expect(html).toContain(`data-preset="${preset}"`);
    expect(html).not.toMatch(/data-preset="[a-z]+"[^>]*aria-pressed="true"/);
    const escolhida = renderToStaticMarkup(
      createElement(RenderPanel, props({ ...DEFAULT_RENDER_ATMOSPHERE, clouds: { ...DEFAULT_RENDER_ATMOSPHERE.clouds, style: 'layered', preset: 'cirrus' } })),
    );
    expect(escolhida).toMatch(/data-preset="cirrus"[^>]*aria-pressed="true"/);
    expect(escolhida).not.toMatch(/data-preset="partly"[^>]*aria-pressed="true"/);
  });

  it('textos nos sete idiomas', () => {
    const dicts = { pt: PT_RENDER, en: EN_RENDER, es: ES_RENDER, de: DE_RENDER, fr: FR_RENDER, it: IT_RENDER, pl: PL_RENDER } as unknown as Record<string, Record<string, string>>;
    const chaves = [
      'render.sky.preset.group',
      'render.sky.preset.label',
      'render.sky.preset.hint',
      'render.sky.preset.clear',
      'render.sky.preset.few',
      'render.sky.preset.partly',
      'render.sky.preset.overcast',
      'render.sky.preset.cirrus',
      'render.undo.cloudPreset',
    ];
    for (const chave of chaves) for (const [lang, dic] of Object.entries(dicts)) expect(dic[chave], `${lang}/${chave}`).toBeTruthy();
    expect(t('pt', 'render.sky.preset.partly')).toBe('Parcialmente nublado');
    expect(t('en', 'render.sky.preset.overcast')).toBe('Overcast');
    expect(t('de', 'render.sky.preset.clear')).toBe('Klar');
    expect(t('pl', 'render.sky.preset.cirrus')).toBe('Chmury pierzaste');
  });
});
