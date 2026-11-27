/**
 * Seção Sol e localização (W10a) — campos, limites, reset e persistência.
 *
 * Ambiente `node` sem DOM: o markup vem de `react-dom/server` e o que se prova é o contrato público
 * (ids, faixas, textos, patch exato). A posição do sol em si tem teste próprio em `sunPosition.test.ts`.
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
  DEFAULT_RENDER_SUN,
  RENDER_DESKTOP_LIMITS,
} from '@hestia/model';
import { RenderPanel, DEFAULT_PANEL_UI, type RenderPanelProps } from './RenderPanel.tsx';
import { DEFAULT_PANEL_SESSION } from './QualitySection.tsx';
import { changedInProjectSection, sectionResetPatch, sunPatch } from './projectSettings.ts';
import { dateProblem, decimalProblem, SUN_LIMITS } from './limits.ts';
import { formatHora } from './SunSection.tsx';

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
  ui: { ...DEFAULT_PANEL_UI, advanced: true, openSections: ['sun'] },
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

describe('W10a — patch exato (persistência em Project.render.atmosphere)', () => {
  it('cada campo grava só a própria chave', () => {
    expect(sunPatch({ timeOfDay: 9.5 })).toEqual({ atmosphere: { timeOfDay: 9.5 } });
    expect(sunPatch({ date: '2026-12-21' })).toEqual({ atmosphere: { date: '2026-12-21' } });
    expect(sunPatch({ timeZone: -3 })).toEqual({ atmosphere: { timeZone: -3 } });
    expect(sunPatch({ latitude: -23.55 })).toEqual({ atmosphere: { latitude: -23.55 } });
    expect(sunPatch({ longitude: -46.63 })).toEqual({ atmosphere: { longitude: -46.63 } });
    expect(sunPatch({ trueNorthOffset: 15 })).toEqual({ atmosphere: { trueNorthOffset: 15 } });
    expect(sunPatch({ sun: { intensity: 1.4 } })).toEqual({ atmosphere: { sun: { intensity: 1.4 } } });
  });

  it('hora decimal vira HH:MM (24 vira 00:00)', () => {
    expect(formatHora(0)).toBe('00:00');
    expect(formatHora(14.5)).toBe('14:30');
    expect(formatHora(9.25)).toBe('09:15');
    expect(formatHora(24)).toBe('00:00');
    expect(formatHora(Number.NaN)).toBe('—');
  });
});

describe('W10a — limites sem clamp', () => {
  it('hora aceita 0…24 e recusa fora', () => {
    expect(decimalProblem('0', SUN_LIMITS.timeOfDayMin, SUN_LIMITS.timeOfDayMax, 'Hora do dia').value).toBe(0);
    expect(decimalProblem('24', SUN_LIMITS.timeOfDayMin, SUN_LIMITS.timeOfDayMax, 'Hora do dia').value).toBe(24);
    expect(decimalProblem('24,5', SUN_LIMITS.timeOfDayMin, SUN_LIMITS.timeOfDayMax, 'Hora do dia').value).toBeNull();
  });

  it('fuso aceita −12…+14, latitude −90…90 e longitude −180…180', () => {
    expect(decimalProblem('-12', SUN_LIMITS.timeZoneMin, SUN_LIMITS.timeZoneMax, 'Fuso').value).toBe(-12);
    expect(decimalProblem('14', SUN_LIMITS.timeZoneMin, SUN_LIMITS.timeZoneMax, 'Fuso').value).toBe(14);
    expect(decimalProblem('14,5', SUN_LIMITS.timeZoneMin, SUN_LIMITS.timeZoneMax, 'Fuso').value).toBeNull();
    expect(decimalProblem('-90', SUN_LIMITS.latitudeMin, SUN_LIMITS.latitudeMax, 'Latitude').value).toBe(-90);
    expect(decimalProblem('91', SUN_LIMITS.latitudeMin, SUN_LIMITS.latitudeMax, 'Latitude').value).toBeNull();
    expect(decimalProblem('-180', SUN_LIMITS.longitudeMin, SUN_LIMITS.longitudeMax, 'Longitude').value).toBe(-180);
    expect(decimalProblem('180', SUN_LIMITS.longitudeMin, SUN_LIMITS.longitudeMax, 'Longitude').value).toBe(180);
    expect(decimalProblem('181', SUN_LIMITS.longitudeMin, SUN_LIMITS.longitudeMax, 'Longitude').value).toBeNull();
  });

  it('norte aceita −180…180 e intensidade 0…2', () => {
    expect(decimalProblem('-180', SUN_LIMITS.northMin, SUN_LIMITS.northMax, 'Norte').value).toBe(-180);
    expect(decimalProblem('180', SUN_LIMITS.northMin, SUN_LIMITS.northMax, 'Norte').value).toBe(180);
    expect(decimalProblem('181', SUN_LIMITS.northMin, SUN_LIMITS.northMax, 'Norte').value).toBeNull();
    expect(decimalProblem('0', SUN_LIMITS.intensityMin, SUN_LIMITS.intensityMax, 'Intensidade').value).toBe(0);
    expect(decimalProblem('2', SUN_LIMITS.intensityMin, SUN_LIMITS.intensityMax, 'Intensidade').value).toBe(2);
    expect(decimalProblem('2,1', SUN_LIMITS.intensityMin, SUN_LIMITS.intensityMax, 'Intensidade').value).toBeNull();
  });

  it('data exige AAAA-MM-DD existente (recusa sem corrigir)', () => {
    expect(dateProblem('2026-12-21')).toBeNull();
    expect(dateProblem('2024-02-29')).toBeNull();
    expect(dateProblem('2026-02-29')).not.toBeNull();
    expect(dateProblem('21/12/2026')).not.toBeNull();
  });
});

describe('W10a — reset e contagem de campos alterados', () => {
  it('reset da seção volta aos padrões do schema (valores literais)', () => {
    expect(sectionResetPatch('sun')).toEqual({
      atmosphere: {
        timeOfDay: 14,
        date: '2000-01-01',
        timeZone: 0,
        latitude: 0,
        longitude: 0,
        trueNorthOffset: 0,
        sun: { intensity: 1 },
      },
    });
  });

  it('conta hora, local e intensidade alterados', () => {
    const render = {
      ...props().render,
      atmosphere: {
        ...DEFAULT_RENDER_ATMOSPHERE,
        timeOfDay: 9,
        latitude: -23.55,
        sun: { ...DEFAULT_RENDER_SUN, intensity: 1.5 },
      },
    };
    expect(changedInProjectSection(render, 'sun')).toBe(3);
    expect(changedInProjectSection(props().render, 'sun')).toBe(0);
  });
});

describe('W10a — markup da seção', () => {
  it('mostra os sete campos, o deslizador, a leitura e o estudo solar', () => {
    const chunk = sectionOf(html(), 'sun');
    expect(chunk).toContain('Sol e localização');
    for (const id of [
      'rp-sun-hour',
      'rp-sun-hour-slider',
      'rp-sun-date',
      'rp-sun-time-zone',
      'rp-sun-latitude',
      'rp-sun-longitude',
      'rp-sun-north',
      'rp-sun-intensity',
    ]) {
      expect(chunk).toContain(`id="${id}"`);
    }
    expect(chunk).toMatch(/id="rp-sun-hour-slider"[^>]*type="range"/);
    expect(chunk).toContain('min="0"');
    expect(chunk).toContain('max="24"');
    expect(chunk).toContain('Elevação');
    expect(chunk).toContain('azimute');
    expect(chunk).toContain('Nascer');
    expect(chunk).toContain('Pôr');
    expect(chunk).toContain('Estudo solar');
    expect(chunk).toContain('Iniciar estudo solar');
    expect(chunk).toContain('aria-pressed="false"');
  });

  it('readOnly desabilita os campos com motivo', () => {
    const markup = html({ readOnly: true });
    const chunk = sectionOf(markup, 'sun');
    for (const id of ['rp-sun-hour', 'rp-sun-hour-slider', 'rp-sun-date', 'rp-sun-latitude']) {
      expect(chunk).toMatch(new RegExp(`id="${id}"[^>]*disabled`));
    }
    expect(markup).toContain('Configuração de uma versão mais nova: somente leitura.');
  });

  it('a seção fica logo depois da Saída, antes de Sombras', () => {
    const markup = html();
    const order = ['quality', 'output', 'sun', 'shadows', 'ground', 'camera', 'atmosphere', 'lighting', 'textures'];
    const positions = order.map((id) => markup.indexOf(`data-section="${id}"`));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it('abrir a seção não grava no projeto nem na sessão', () => {
    const p = props();
    renderToStaticMarkup(createElement(RenderPanel, p));
    expect(p.onProject).not.toHaveBeenCalled();
    expect(p.onSession).not.toHaveBeenCalled();
  });

  it('W45: sem localização, mostra a dica de São Paulo (fuso −3) e o atalho para definir', () => {
    const markup = html({
      render: {
        ...props().render,
        atmosphere: { ...DEFAULT_RENDER_ATMOSPHERE, timeZone: -3, latitude: -23.55, longitude: -46.63 },
        localizacaoNaoDefinida: true,
      },
    });
    const chunk = sectionOf(markup, 'sun');
    expect(chunk).toContain('data-field="rp-sun-location-default"');
    expect(chunk).toContain('Localização não definida — usando São Paulo.');
    expect(chunk).toMatch(/<button[^>]*type="button"[^>]*>Definir localização<\/button>/);
  });

  it('W45: em outro fuso, a dica fala da longitude do fuso (literal)', () => {
    const markup = html({
      render: {
        ...props().render,
        atmosphere: { ...DEFAULT_RENDER_ATMOSPHERE, timeZone: 1, latitude: 0, longitude: 15 },
        localizacaoNaoDefinida: true,
      },
    });
    expect(sectionOf(markup, 'sun')).toContain('Localização não definida — usando a longitude do fuso.');
  });

  it('W45: com localização gravada, a dica não aparece', () => {
    const markup = html({
      render: {
        ...props().render,
        atmosphere: { ...DEFAULT_RENDER_ATMOSPHERE, timeZone: -3, latitude: -23.55, longitude: -46.63 },
        localizacaoNaoDefinida: false,
      },
    });
    expect(sectionOf(markup, 'sun')).not.toContain('rp-sun-location-default');
  });
});
