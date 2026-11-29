/**
 * W34 — deslizadores numéricos: matemática do arrasto/teclado e contrato público dos campos.
 *
 * O repositório roda em `node` (sem DOM/jsdom/testing-library), então o gesto é provado pela parte
 * pura (`slider.ts`) com valores literais e o markup por `react-dom/server`. Assim os testes cobrem
 * prévia contínua, commit único, Shift/Ctrl, limites, teclado e a presença do trilho em cada seção.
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
import { t } from '../../../editor/i18n.ts';
import { DE_RENDER, EN_RENDER, ES_RENDER, FR_RENDER, IT_RENDER, PL_RENDER, PT_RENDER } from '../../../editor/i18n/areas/render.ts';
import { createPreviewScheduler } from './commit.ts';
import { DecimalField } from './DecimalField.tsx';
import { NumberField } from './fields.tsx';
import { DEFAULT_PANEL_SESSION } from './QualitySection.tsx';
import { DEFAULT_PANEL_UI, RenderPanel, type RenderPanelProps } from './RenderPanel.tsx';
import {
  createDragGesture,
  doubleClickReset,
  dragSliderValue,
  effectiveSliderStep,
  formatSliderValue,
  keyboardSliderValue,
  snapSliderValue,
} from './slider.ts';

describe('W34 — arrasto horizontal (valores literais)', () => {
  it('4 px = um passo; Shift deixa 10× mais fino; Ctrl usa passo inteiro', () => {
    expect(dragSliderValue(0.5, 40, 0.05, { min: 0, max: 2 })).toBe(1);
    expect(dragSliderValue(0.5, 40, 0.05, { min: 0, max: 2, mods: { shift: true } })).toBe(0.55);
    expect(dragSliderValue(0.5, 40, 0.05, { max: 20, mods: { ctrl: true } })).toBe(11);
    expect(effectiveSliderStep(0.05)).toBe(0.05);
    expect(effectiveSliderStep(0.05, { shift: true })).toBe(0.005);
    expect(effectiveSliderStep(0.05, { ctrl: true })).toBe(1);
  });

  it('prende em min/max e encaixa no passo sem ruído de ponto flutuante', () => {
    expect(dragSliderValue(0, -40, 0.05, { min: 0, max: 1 })).toBe(0);
    expect(dragSliderValue(0.95, 40, 0.05, { min: 0, max: 1 })).toBe(1);
    expect(snapSliderValue(0.53, 0.05)).toBe(0.55);
    expect(formatSliderValue(0.30000000000000004)).toBe('0.3');
  });

  it('campo inteiro nunca desce abaixo de 1 no passo (Shift/Ctrl)', () => {
    expect(effectiveSliderStep(10, {}, true)).toBe(10);
    expect(effectiveSliderStep(10, { shift: true }, true)).toBe(1);
    expect(effectiveSliderStep(0.05, { ctrl: true }, true)).toBe(1);
    expect(dragSliderValue(320, 4, 10, { min: 320, max: 8192, integer: true })).toBe(330);
  });
});

describe('W34 — duplo clique no rótulo', () => {
  it('restaura o padrão uma vez e evita a seleção do texto do rótulo', () => {
    const onReset = vi.fn();
    const preventDefault = vi.fn();
    const handler = doubleClickReset(onReset);
    expect(handler).toBeTypeOf('function');
    handler?.({ preventDefault });
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(doubleClickReset(undefined)).toBeUndefined();
  });
});

describe('W34 — teclado do trilho', () => {
  it('setas = 1 passo, PageUp/PageDown = 10, Home/End = limites', () => {
    expect(keyboardSliderValue(0.5, 'ArrowUp', { step: 0.05, min: 0, max: 1 })).toBe(0.55);
    expect(keyboardSliderValue(0.5, 'ArrowRight', { step: 0.05, min: 0, max: 1 })).toBe(0.55);
    expect(keyboardSliderValue(0.5, 'ArrowDown', { step: 0.05, min: 0, max: 1 })).toBe(0.45);
    expect(keyboardSliderValue(0.5, 'PageUp', { step: 0.05, min: 0, max: 1 })).toBe(1);
    expect(keyboardSliderValue(0.5, 'PageDown', { step: 0.05, min: 0, max: 1 })).toBe(0);
    expect(keyboardSliderValue(0.5, 'Home', { step: 0.05, min: 0, max: 1 })).toBe(0);
    expect(keyboardSliderValue(0.5, 'End', { step: 0.05, min: 0, max: 1 })).toBe(1);
    expect(keyboardSliderValue(0, 'ArrowDown', { step: 0.05, min: 0, max: 1 })).toBe(0);
    expect(keyboardSliderValue(0.5, 'Enter', { step: 0.05, min: 0, max: 1 })).toBeNull();
  });

  it('campo inteiro anda de 1 em 1 no Shift e de 10 em 10 sem modificador', () => {
    expect(keyboardSliderValue(320, 'ArrowUp', { step: 10, min: 320, max: 8192, integer: true })).toBe(330);
    expect(keyboardSliderValue(320, 'PageUp', { step: 10, min: 320, max: 8192, integer: true })).toBe(420);
  });
});

describe('W34 — um gesto: prévia contínua e UM commit', () => {
  it('cada movimento chama onPreview; soltar chama onCommit uma única vez', () => {
    const previews: number[] = [];
    const commits: number[] = [];
    const gesture = createDragGesture({
      start: 0.4,
      step: 0.05,
      min: 0,
      max: 1,
      onPreview: (value) => previews.push(value),
      onCommit: (value) => commits.push(value),
    });
    gesture.move(4);
    gesture.move(8);
    expect(previews).toEqual([0.45, 0.5]);
    expect(commits).toEqual([]);
    expect(gesture.end()).toBe(true);
    expect(commits).toEqual([0.5]);
    expect(gesture.end()).toBe(false);
    expect(commits).toEqual([0.5]);
  });

  it('voltar ao valor inicial não commita; cancelar devolve a prévia ao início', () => {
    const previews: number[] = [];
    const commits: number[] = [];
    const gesture = createDragGesture({
      start: 0.4,
      step: 0.05,
      min: 0,
      max: 1,
      onPreview: (value) => previews.push(value),
      onCommit: (value) => commits.push(value),
    });
    gesture.move(8);
    gesture.move(0);
    expect(gesture.end()).toBe(false);
    expect(commits).toEqual([]);

    const previewsCancelada: number[] = [];
    const cancelada = createDragGesture({
      start: 0.4,
      step: 0.05,
      min: 0,
      max: 1,
      onPreview: (value) => previewsCancelada.push(value),
      onCommit: (value) => commits.push(value),
    });
    cancelada.move(8);
    cancelada.cancel();
    expect(previewsCancelada).toEqual([0.5, 0.4]);
    expect(commits).toEqual([]);
  });

  it('a prévia não fica presa no debounce: arrasto contínuo emite durante o movimento', () => {
    vi.useFakeTimers();
    try {
      const emit = vi.fn();
      const scheduler = createPreviewScheduler<number>(emit);
      for (let value = 0; value < 10; value += 1) {
        scheduler.push(value);
        vi.advanceTimersByTime(17);
      }
      expect(emit.mock.calls.length).toBeGreaterThanOrEqual(4);
      expect(emit).toHaveBeenCalledWith(1);
      expect(emit).toHaveBeenCalledWith(5);
      scheduler.cancel();
    } finally {
      vi.useRealTimers();
    }
  });

  it('valor recusado pela validação do campo não vira prévia nem commit', () => {
    const validate = (value: number): string | null => (value > 400 ? 'grande demais' : null);
    const commits: number[] = [];
    const gesture = createDragGesture({
      start: 320,
      step: 10,
      integer: true,
      validate,
      onCommit: (value) => commits.push(value),
    });
    gesture.move(400);
    expect(gesture.value()).toBeNull();
    expect(gesture.end()).toBe(false);
    expect(commits).toEqual([]);
  });
});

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
  ui: { ...DEFAULT_PANEL_UI, advanced: true, openSections: ['quality', 'output', 'sun', 'shadows', 'ground', 'camera', 'atmosphere'] },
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

describe('W34 — markup do campo e das seções', () => {
  it('DecimalField com min/max mostra número editável + trilho com aria e limites', () => {
    const markup = renderToStaticMarkup(
      createElement(DecimalField, {
        id: 'rp-teste',
        label: 'Cobertura',
        value: 0.5,
        min: 0,
        max: 1,
        step: 0.05,
        onCommit: vi.fn(),
      }),
    );
    expect(markup).toContain('class="rp-input rp-number-input"');
    expect(markup).toContain('class="rp-drag-label"');
    expect(markup).toContain('id="rp-teste-range"');
    expect(markup).toMatch(/type="range"[^>]*min="0"[^>]*max="1"[^>]*step="0.05"/);
    expect(markup).toContain('aria-valuemin="0"');
    expect(markup).toContain('aria-valuemax="1"');
    expect(markup).toContain('aria-valuenow="0.5"');
    expect(markup).toContain('aria-label="Deslizador de Cobertura"');
  });

  it('slider={false} esconde o trilho mas mantém o número editável', () => {
    const markup = renderToStaticMarkup(
      createElement(DecimalField, {
        id: 'rp-teste',
        label: 'Cobertura',
        value: 0.5,
        min: 0,
        max: 1,
        slider: false,
        onCommit: vi.fn(),
      }),
    );
    expect(markup).not.toContain('type="range"');
    expect(markup).toContain('class="rp-input rp-number-input"');
  });

  it('NumberField inteiro também ganha trilho dentro dos limites', () => {
    const markup = renderToStaticMarkup(
      createElement(NumberField, {
        id: 'rp-inteiro',
        label: 'Largura',
        value: 320,
        min: 320,
        max: 8192,
        onCommit: vi.fn(),
      }),
    );
    expect(markup).toContain('id="rp-inteiro-range"');
    expect(markup).toMatch(/aria-valuemin="320"[^>]*aria-valuemax="8192"[^>]*aria-valuenow="320"/);
  });

  it('as seções com faixa renderizam trilho; hora/data/coordenadas mantêm o campo atual', () => {
    // O painel é dividido em abas: junta o markup das abas que trazem as seções conferidas.
    const markup = (['quality', 'sky', 'output'] as const)
      .map((activeTab) => html({ ui: { ...DEFAULT_PANEL_UI, advanced: true, activeTab, openSections: [] } }))
      .join('');
    for (const id of [
      'rp-width',
      'rp-exposure-ev',
      'rp-grade-saturation',
      'rp-shadow-sharpness',
      'rp-ground-roughness',
      'rp-sky-cloud-density',
      'rp-sky-fog-density',
      'rp-sun-intensity',
    ]) {
      expect(markup).toContain(`id="${id}-range"`);
    }
    expect(sectionOf(markup, 'sun')).toContain('id="rp-sun-hour-slider"');
    expect(markup).not.toContain('id="rp-sun-hour-range"');
    expect(markup).not.toContain('id="rp-sun-latitude-range"');
    expect(markup).not.toContain('id="rp-sun-longitude-range"');
    expect(markup).not.toContain('id="rp-sun-date-range"');
  });
});

describe('W34 — chaves i18n nos sete idiomas', () => {
  const DICS: Record<string, Record<string, string>> = {
    pt: PT_RENDER as unknown as Record<string, string>,
    en: EN_RENDER as unknown as Record<string, string>,
    es: ES_RENDER as unknown as Record<string, string>,
    de: DE_RENDER as unknown as Record<string, string>,
    fr: FR_RENDER as unknown as Record<string, string>,
    it: IT_RENDER as unknown as Record<string, string>,
    pl: PL_RENDER as unknown as Record<string, string>,
  };
  const CHAVES = ['render.slider.label', 'render.slider.dragHint'];

  it('todas as chaves existem e têm valor nos sete idiomas', () => {
    for (const chave of CHAVES) {
      for (const [lang, dic] of Object.entries(DICS)) {
        expect(dic[chave], `${lang}/${chave}`).toBeTruthy();
      }
    }
  });

  it('valores literais conferidos na mão', () => {
    expect(t('pt', 'render.slider.label', { label: 'Cobertura' })).toBe('Deslizador de Cobertura');
    expect(t('en', 'render.slider.label', { label: 'Coverage' })).toBe('Slider for Coverage');
    expect(t('de', 'render.slider.label', { label: 'Deckung' })).toBe('Schieberegler für Deckung');
    expect(t('pl', 'render.slider.dragHint')).toContain('Ctrl');
  });
});
