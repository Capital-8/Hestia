/**
 * Seções Sombras, Terreno e Câmera/exposição (F2.7; `UI §7.6`–`§7.9`).
 *
 * O teste usa `react-dom/server` (ambiente `node`, sem DOM): confere o patch exato que cada seção
 * entregaria, a recusa sem clamp, os motivos de desabilitação, a ordem das seções e o reset de seção.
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
} from '@hestia/model';
import { RenderPanel, DEFAULT_PANEL_UI, type RenderPanelProps } from './RenderPanel.tsx';
import { DEFAULT_PANEL_SESSION } from './QualitySection.tsx';
import { FUTURE_SECTIONS } from './RenderSection.tsx';
import {
  atmospherePatch,
  changedInProjectSection,
  groundPatch,
  sectionResetPatch,
  shadowsPatch,
} from './projectSettings.ts';
import { colorProblem, decimalProblem } from './limits.ts';

const props = (over: Partial<RenderPanelProps> = {}): RenderPanelProps => ({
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
  ui: { ...DEFAULT_PANEL_UI, advanced: true, openSections: ['shadows', 'ground', 'camera'] },
  onProject: vi.fn(),
  onSession: vi.fn(),
  onPreview: vi.fn(),
  onUi: vi.fn(),
  onResetSection: vi.fn(),
  onResetAll: vi.fn(),
  ...over,
});

const html = (over: Partial<RenderPanelProps> = {}): string => renderToStaticMarkup(createElement(RenderPanel, props(over)));

const sectionOf = (markup: string, id: string): string => {
  const start = markup.indexOf(`data-section="${id}"`);
  if (start < 0) return '';
  const next = markup.indexOf('data-section="', start + 1);
  return markup.slice(start, next < 0 ? undefined : next);
};

describe('F2.7 — patch exato por campo de projeto', () => {
  it('Sombras grava só a chave do campo em `render.shadows`', () => {
    expect(shadowsPatch({ quality: 'ultra' })).toEqual({ shadows: { quality: 'ultra' } });
    expect(shadowsPatch({ enabled: false })).toEqual({ shadows: { enabled: false } });
    expect(shadowsPatch({ sharpness: 0.75 })).toEqual({ shadows: { sharpness: 0.75 } });
  });

  it('Terreno grava só a chave do campo em `render.ground`', () => {
    expect(groundPatch({ mode: 'plane' })).toEqual({ ground: { mode: 'plane' } });
    expect(groundPatch({ color: '#9d9c96' })).toEqual({ ground: { color: '#9d9c96' } });
    expect(groundPatch({ roughness: 0.6 })).toEqual({ ground: { roughness: 0.6 } });
  });

  it('Câmera/exposição grava em `atmosphere.exposure/grade`', () => {
    expect(atmospherePatch({ exposure: { auto: false } })).toEqual({ atmosphere: { exposure: { auto: false } } });
    expect(atmospherePatch({ exposure: { ev: -1.5 } })).toEqual({ atmosphere: { exposure: { ev: -1.5 } } });
    expect(atmospherePatch({ grade: { saturation: 1.25 } })).toEqual({ atmosphere: { grade: { saturation: 1.25 } } });
    expect(atmospherePatch({ grade: { vignette: 0.2 } })).toEqual({ atmosphere: { grade: { vignette: 0.2 } } });
  });
});

describe('F2.7 — faixa fora do permitido não vira valor (sem clamp)', () => {
  it('nitidez, EV e cor inválidos devolvem `value: null`', () => {
    expect(decimalProblem('1.2', 0, 1, 'Nitidez').value).toBeNull();
    expect(decimalProblem('1,2', 0, 1, 'Nitidez').value).toBeNull();
    expect(decimalProblem('7', -5, 5, 'Compensação (EV)').value).toBeNull();
    expect(colorProblem('9d9c96')).not.toBeNull();
  });

  it('valores no limite são aceitos sem arredondar', () => {
    expect(decimalProblem('0', 0, 1, 'Nitidez').value).toBe(0);
    expect(decimalProblem('1', 0, 1, 'Nitidez').value).toBe(1);
    expect(decimalProblem('-1,5', -5, 5, 'Compensação (EV)').value).toBe(-1.5);
    expect(colorProblem('#9d9c96')).toBeNull();
  });
});

describe('F2.7 — desabilitação com motivo', () => {
  it('sombras desligadas desabilitam qualidade e nitidez com o motivo', () => {
    const chunk = sectionOf(
      html({
        render: { ...props().render, shadows: { ...DEFAULT_RENDER_SHADOWS, enabled: false } },
        ui: { ...DEFAULT_PANEL_UI, advanced: true, activeTab: 'sky' },
      }),
      'shadows',
    );
    expect(chunk).toMatch(/id="rp-shadow-quality"[^>]*disabled/);
    expect(chunk).toMatch(/id="rp-shadow-sharpness"[^>]*disabled/);
    expect(chunk).toContain('Sombras desligadas');
    expect(chunk).toMatch(/id="rp-cloud-shadow"[^>]*disabled/);
    expect(chunk).toContain('Sombra de nuvem entra com a atmosfera física (F3)');
  });

  it('cor do piso só vale com o plano neutro; no modo projeto mostra a nota', () => {
    const projeto = sectionOf(html({ ui: { ...DEFAULT_PANEL_UI, advanced: true, activeTab: 'sky' } }), 'ground');
    expect(projeto).toMatch(/id="rp-ground-color"[^>]*disabled/);
    expect(projeto).toContain('Só vale com o plano neutro');
    expect(projeto).toContain('Sem terreno no projeto, cai no plano neutro');

    const plano = sectionOf(
      html({
        render: { ...props().render, ground: { ...DEFAULT_RENDER_GROUND, mode: 'plane' } },
        ui: { ...DEFAULT_PANEL_UI, advanced: true, activeTab: 'sky' },
      }),
      'ground',
    );
    expect(plano).not.toMatch(/id="rp-ground-color"[^>]*disabled/);
    expect(plano).not.toMatch(/id="rp-ground-roughness"[^>]*disabled/);
  });

  it('com exposição automática a compensação em EV continua habilitada', () => {
    const chunk = sectionOf(html({ ui: { ...DEFAULT_PANEL_UI, advanced: true, activeTab: 'quality' } }), 'camera');
    expect(chunk).toContain('Modo de exposição');
    expect(chunk).not.toMatch(/id="rp-exposure-ev"[^>]*disabled/);
    expect(chunk).toContain('Compensação (EV)');
  });

  it('bloom, temperatura, DOF e motion blur ficam ativos; lente, aberração e FOV seguem com selo F7', () => {
    const chunk = sectionOf(html({ ui: { ...DEFAULT_PANEL_UI, advanced: true, activeTab: 'quality' } }), 'camera');
    for (const field of [
      'rp-grade-bloom',
      'rp-grade-temperature',
      'rp-grade-temperature-strength',
      'rp-dof-enabled',
      'rp-dof-focus',
      'rp-dof-aperture',
      'rp-motion-blur',
    ]) {
      expect(chunk).toContain(`data-field="${field}"`);
      expect(chunk).not.toMatch(new RegExp(`id="${field}"[^>]*disabled`));
    }
    for (const field of ['rp-lens-flare', 'rp-chromatic-aberration', 'rp-fov']) {
      expect(chunk).toContain(`data-field="${field}"`);
    }
    expect(chunk).not.toContain('Bloom — F7.');
    expect(chunk).not.toContain('Temperatura de cor — F7.');
    expect(chunk).not.toContain('Profundidade de campo — F7.');
    expect(chunk).toContain('Lens flare — F7.');
  });

  it('readOnly desabilita os campos das abas de cena/céu e câmera', () => {
    const sky = html({ readOnly: true, ui: { ...DEFAULT_PANEL_UI, advanced: true, activeTab: 'sky' } });
    for (const id of ['rp-shadows-enabled', 'rp-ground-mode']) {
      expect(sky).toMatch(new RegExp(`id="${id}"[^>]*disabled`));
    }
    expect(sky).toContain('Configuração de uma versão mais nova: somente leitura.');

    const cam = html({ readOnly: true, ui: { ...DEFAULT_PANEL_UI, advanced: true, activeTab: 'quality' } });
    for (const id of ['rp-exposure-mode', 'rp-exposure-ev']) {
      expect(cam).toMatch(new RegExp(`id="${id}"[^>]*disabled`));
    }
  });
});

describe('F2.7 — reset de seção e ordem', () => {
  it('reset de seção restaura os padrões (valores literais)', () => {
    expect(sectionResetPatch('shadows')).toEqual({ shadows: { enabled: true, quality: 'high', sharpness: 0.5, cloudShadow: true } });
    expect(sectionResetPatch('ground')).toEqual({ ground: { mode: 'project', color: '#9d9c96', roughness: 0.95 } });
    expect(sectionResetPatch('camera')).toEqual({
      atmosphere: {
        exposure: { auto: true, mode: 'auto', ev: 0 },
        grade: { saturation: 1, vignette: 0, bloom: 0.1, colorTemperature: 6500, colorTemperatureStrength: 0 },
      },
      lens: { dofEnabled: false, focusDistance: 10, aperture: 5.6, motionBlur: 0 },
    });
  });

  it('conta os campos alterados por seção para a confirmação do reset', () => {
    const render = {
      ...props().render,
      shadows: { ...DEFAULT_RENDER_SHADOWS, enabled: false, quality: 'ultra' as const },
    };
    expect(changedInProjectSection(render, 'shadows')).toBe(2);
    expect(changedInProjectSection(props().render, 'ground')).toBe(0);
  });

  it('as abas organizam a ordem das seções em Qualidade+Imagem e Céu+Sol', () => {
    const q = html({ ui: { ...DEFAULT_PANEL_UI, advanced: true, activeTab: 'quality' } });
    const qOrder = ['quality', 'image', 'camera', 'textures'].map((id) => q.indexOf(`data-section="${id}"`));
    expect(qOrder.every((pos) => pos >= 0)).toBe(true);
    expect([...qOrder].sort((a, b) => a - b)).toEqual(qOrder);

    const s = html({ ui: { ...DEFAULT_PANEL_UI, advanced: true, activeTab: 'sky' } });
    const sOrder = ['sun', 'atmosphere', 'shadows', 'ground'].map((id) => s.indexOf(`data-section="${id}"`));
    expect(sOrder.every((pos) => pos >= 0)).toBe(true);
    expect([...sOrder].sort((a, b) => a - b)).toEqual(sOrder);
  });

  it('FUTURE_SECTIONS não tem mais as seções entregues', () => {
    expect(FUTURE_SECTIONS.map((section) => section.id)).toEqual([]);
  });

  it('as três seções não gravam em `sessionStorage` ao renderizar', () => {
    const setItem = vi.fn();
    const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: { setItem, getItem: () => null, removeItem: () => undefined, clear: () => undefined },
    });
    try {
      const p = props();
      renderToStaticMarkup(createElement(RenderPanel, p));
      expect(setItem).not.toHaveBeenCalled();
      expect(p.onSession).not.toHaveBeenCalled();
    } finally {
      if (original) Object.defineProperty(globalThis, 'sessionStorage', original);
      else delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
    }
  });
});
