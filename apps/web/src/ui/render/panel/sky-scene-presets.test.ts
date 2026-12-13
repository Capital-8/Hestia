/**
 * Parte A (0.2.9): 9 predefinições de cena de céu + opção de aparência noturna.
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
  RENDER_DESKTOP_LIMITS,
  RENDER_SKY_SCENE_PRESETS,
  RENDER_SKY_SCENE_PRESET_VALUES,
  renderSettingsHash,
  renderSettingsOf,
  type Project,
} from '@hestia/model';
import { DE_RENDER, EN_RENDER, ES_RENDER, FR_RENDER, IT_RENDER, PL_RENDER, PT_RENDER } from '../../../editor/i18n/areas/render.ts';
import { DEFAULT_PANEL_SESSION } from './QualitySection.tsx';
import { DEFAULT_PANEL_UI, RenderPanel, type RenderPanelProps } from './RenderPanel.tsx';
import { atmospherePatch, skyScenePresetPatch } from './projectSettings.ts';

const props = (): RenderPanelProps => ({
  render: {
    output: { ...DEFAULT_RENDER_OUTPUT },
    quality: { ...DEFAULT_PROJECT_RENDER_QUALITY },
    shadows: { ...DEFAULT_RENDER_SHADOWS },
    ground: { ...DEFAULT_RENDER_GROUND },
    atmosphere: { ...DEFAULT_RENDER_ATMOSPHERE },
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

describe('cenas predefinidas do céu (Parte A)', () => {
  it('as nove predefinições reproduzem os ajustes exatos das folhas correspondentes', () => {
    expect(RENDER_SKY_SCENE_PRESETS).toEqual([
      'morningCumulus',
      'middayClear',
      'partlyCloudy',
      'overcastPreRain',
      'cirrusSky',
      'afternoonSilver',
      'pinkSunset',
      'sunRays',
      'fullMoonNight',
    ]);
    expect(RENDER_SKY_SCENE_PRESET_VALUES.morningCumulus.timeOfDay).toBe(9.0);
    expect(RENDER_SKY_SCENE_PRESET_VALUES.morningCumulus.clouds.density).toBe(0.45);
    expect(RENDER_SKY_SCENE_PRESET_VALUES.middayClear.timeOfDay).toBe(12.5);
    expect(RENDER_SKY_SCENE_PRESET_VALUES.partlyCloudy.clouds.altocumulus).toBe(0.25);
    expect(RENDER_SKY_SCENE_PRESET_VALUES.overcastPreRain.clouds.density).toBe(0.9);
    expect(RENDER_SKY_SCENE_PRESET_VALUES.cirrusSky.clouds.cirrus).toBe(0.7);
    expect(RENDER_SKY_SCENE_PRESET_VALUES.afternoonSilver.timeOfDay).toBe(16.75);
    expect(RENDER_SKY_SCENE_PRESET_VALUES.pinkSunset.timeOfDay).toBe(18.21);
    expect(RENDER_SKY_SCENE_PRESET_VALUES.pinkSunset.clouds.thickness).toBe(800);
    expect(RENDER_SKY_SCENE_PRESET_VALUES.sunRays.clouds.offsetX).toBe(1150);
    expect(RENDER_SKY_SCENE_PRESET_VALUES.sunRays.photo).toEqual({ godRays: 0.9, lensFlare: 0.45 });
    expect(RENDER_SKY_SCENE_PRESET_VALUES.fullMoonNight.grade).toEqual({ nightLook: true });
    expect(RENDER_SKY_SCENE_PRESET_VALUES.fullMoonNight.date).toBe('2025-04-12');
  });

  it('cada predefinição aplicada é editável e projeta configurações válidas', () => {
    const projectBase: Pick<Project, 'render' | 'localizacao'> = {
      render: {
        version: 1,
        materialOverrides: {},
        output: { ...DEFAULT_RENDER_OUTPUT },
        quality: { ...DEFAULT_PROJECT_RENDER_QUALITY },
        shadows: { ...DEFAULT_RENDER_SHADOWS },
        ground: { ...DEFAULT_RENDER_GROUND },
        atmosphere: { ...DEFAULT_RENDER_ATMOSPHERE },
      },
      localizacao: undefined,
    };
    for (const id of RENDER_SKY_SCENE_PRESETS) {
      const patch = skyScenePresetPatch(id);
      const v = RENDER_SKY_SCENE_PRESET_VALUES[id];
      expect(patch.atmosphere?.timeOfDay).toBe(v.timeOfDay);
      expect(patch.atmosphere?.clouds?.density).toBe(v.clouds.density);
      expect(patch.atmosphere?.clouds?.haze).toBe(v.clouds.haze);
      expect(patch.atmosphere?.clouds?.skyBoost).toBe(v.clouds.skyBoost);
      // Editável depois de aplicada.
      const merged: Pick<Project, 'render' | 'localizacao'> = {
        ...projectBase,
        render: {
          ...projectBase.render!,
          atmosphere: {
            ...projectBase.render!.atmosphere,
            timeOfDay: patch.atmosphere?.timeOfDay ?? projectBase.render!.atmosphere.timeOfDay,
            ...(patch.atmosphere?.date !== undefined ? { date: patch.atmosphere.date } : {}),
            sun: { ...projectBase.render!.atmosphere.sun, ...patch.atmosphere?.sun },
            fog: { ...projectBase.render!.atmosphere.fog, ...patch.atmosphere?.fog },
            exposure: { ...projectBase.render!.atmosphere.exposure, ...patch.atmosphere?.exposure },
            grade: { ...projectBase.render!.atmosphere.grade, ...patch.atmosphere?.grade },
            clouds: { ...projectBase.render!.atmosphere.clouds, ...patch.atmosphere?.clouds, density: 0.33 },
          },
        },
      };
      expect(renderSettingsOf(merged).atmosphere.clouds.density).toBe(0.33);
    }
  });

  it('nightLook é opcional (ausente preserva hash antigo) e o painel renderiza as 9 cenas e o controle', () => {
    const baseSettings = renderSettingsOf({
      render: { ...props().render, version: 1, materialOverrides: {} },
      localizacao: undefined,
    });
    expect('nightLook' in baseSettings.atmosphere.grade).toBe(false);
    const hashBefore = renderSettingsHash(baseSettings);

    const toggled = atmospherePatch({ grade: { nightLook: false } });
    expect(toggled).toEqual({ atmosphere: { grade: { nightLook: false } } });
    expect(renderSettingsHash(baseSettings)).toBe(hashBefore);

    const html = renderToStaticMarkup(createElement(RenderPanel, props()));
    for (const id of RENDER_SKY_SCENE_PRESETS) expect(html).toContain(`data-sky-preset="${id}"`);

    const imgHtml = renderToStaticMarkup(
      createElement(RenderPanel, { ...props(), ui: { ...DEFAULT_PANEL_UI, openSections: ['image'] } }),
    );
    expect(imgHtml).toContain('rp-grade-night-look');
    expect(imgHtml).toMatch(/id="rp-grade-night-look"[^>]*checked/);

    const dicts = { pt: PT_RENDER, en: EN_RENDER, es: ES_RENDER, de: DE_RENDER, fr: FR_RENDER, it: IT_RENDER, pl: PL_RENDER } as unknown as Record<string, Record<string, string>>;
    for (const lang of Object.keys(dicts)) {
      const dict = dicts[lang]!;
      for (const id of RENDER_SKY_SCENE_PRESETS) expect(dict[`render.sky.scenePreset.${id}`], `${lang}/${id}`).toBeTruthy();
      expect(dict['render.image.nightLook.label'], `${lang}/nightLook`).toBeTruthy();
    }
  });
});
