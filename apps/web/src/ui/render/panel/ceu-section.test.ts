/**
 * W20b — seção Céu e atmosfera (nuvens, vento, névoa, lua e estrelas; só CPU).
 *
 * Prova o contrato público: patch exato do `Project.render.atmosphere` (`clouds`/`wind`/`fog`/`sun`
 * lunar), faixas literais do schema, padrão de cada campo e reset de seção, resumo do cabeçalho,
 * markup (`react-dom/server`, ambiente `node`, sem DOM) e as chaves i18n nos sete idiomas.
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
  DEFAULT_RENDER_VOLUMETRIC,
  RENDER_DESKTOP_LIMITS,
  RENDER_VOLUMETRIC_LIMITS,
} from '@hestia/model';
import { t } from '../../../editor/i18n.ts';
import {
  DE_RENDER,
  EN_RENDER,
  ES_RENDER,
  FR_RENDER,
  IT_RENDER,
  PL_RENDER,
  PT_RENDER,
} from '../../../editor/i18n/areas/render.ts';
import { CeuSection, skySummary } from './CeuSection.tsx';
import { DEFAULT_PANEL_SESSION } from './QualitySection.tsx';
import { DEFAULT_PANEL_UI, RenderPanel, type RenderPanelProps } from './RenderPanel.tsx';
import { atmospherePatch, changedInProjectSection, sectionResetPatch } from './projectSettings.ts';
import { decimalProblem, fogStepsProblem, SKY_LIMITS } from './limits.ts';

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
  ui: { ...DEFAULT_PANEL_UI, advanced: true, activeTab: 'sky', openSections: ['atmosphere'] },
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

/** Os 18 campos da seção, na ordem de renderização. */
const CAMPOS = [
  'rp-sky-cloud-auto',
  'rp-sky-cloud-density',
  'rp-sky-cloud-variety',
  'rp-sky-cloud-cirrus',
  'rp-sky-cloud-base-height',
  'rp-sky-cloud-thickness',
  'rp-sky-cloud-offset-x',
  'rp-sky-cloud-offset-z',
  'rp-sky-wind-strength',
  'rp-sky-wind-direction',
  'rp-sky-fog-density',
  'rp-sky-fog-height',
  'rp-sky-fog-steps',
  'rp-sky-moon-intensity',
  'rp-sky-moon-size',
  'rp-sky-star-brightness',
  'rp-sky-volumetric-enabled',
  'rp-sky-volumetric-intensity',
] as const;

describe('W20b — patch exato (Project.render.atmosphere)', () => {
  it('cada campo de nuvem grava só a própria chave', () => {
    expect(atmospherePatch({ clouds: { auto: true } })).toEqual({ atmosphere: { clouds: { auto: true } } });
    expect(atmospherePatch({ clouds: { density: 0.55 } })).toEqual({ atmosphere: { clouds: { density: 0.55 } } });
    expect(atmospherePatch({ clouds: { variety: 0.2 } })).toEqual({ atmosphere: { clouds: { variety: 0.2 } } });
    expect(atmospherePatch({ clouds: { cirrus: 0.8 } })).toEqual({ atmosphere: { clouds: { cirrus: 0.8 } } });
    expect(atmospherePatch({ clouds: { baseHeight: 1500 } })).toEqual({ atmosphere: { clouds: { baseHeight: 1500 } } });
    expect(atmospherePatch({ clouds: { thickness: 900 } })).toEqual({ atmosphere: { clouds: { thickness: 900 } } });
    expect(atmospherePatch({ clouds: { offsetX: -1200 } })).toEqual({ atmosphere: { clouds: { offsetX: -1200 } } });
    expect(atmospherePatch({ clouds: { offsetZ: 800 } })).toEqual({ atmosphere: { clouds: { offsetZ: 800 } } });
  });

  it('vento, névoa e lua/estrelas também gravam uma chave por vez', () => {
    expect(atmospherePatch({ wind: { strength: 0.6 } })).toEqual({ atmosphere: { wind: { strength: 0.6 } } });
    expect(atmospherePatch({ wind: { direction: 135 } })).toEqual({ atmosphere: { wind: { direction: 135 } } });
    expect(atmospherePatch({ fog: { density: 0.2 } })).toEqual({ atmosphere: { fog: { density: 0.2 } } });
    expect(atmospherePatch({ fog: { height: 80 } })).toEqual({ atmosphere: { fog: { height: 80 } } });
    expect(atmospherePatch({ fog: { steps: 16 } })).toEqual({ atmosphere: { fog: { steps: 16 } } });
    expect(atmospherePatch({ sun: { moonIntensity: 1.5 } })).toEqual({ atmosphere: { sun: { moonIntensity: 1.5 } } });
    expect(atmospherePatch({ sun: { moonSize: 2 } })).toEqual({ atmosphere: { sun: { moonSize: 2 } } });
    expect(atmospherePatch({ sun: { starBrightness: 2.5 } })).toEqual({ atmosphere: { sun: { starBrightness: 2.5 } } });
  });

  it('W59 — raios de sol gravam o bloco aditivo (ligado e intensidade)', () => {
    expect(atmospherePatch({ volumetric: { enabled: false } })).toEqual({ atmosphere: { volumetric: { enabled: false } } });
    expect(atmospherePatch({ volumetric: { intensity: 0.25 } })).toEqual({ atmosphere: { volumetric: { intensity: 0.25 } } });
  });
});

describe('W20b — limites literais do schema (sem clamp)', () => {
  it('nuvens: frações em [0,1], base 200…5000 m, espessura 100…3000 m, deslocamento ±20000 m', () => {
    expect(decimalProblem('0', SKY_LIMITS.cloudDensityMin, SKY_LIMITS.cloudDensityMax, 'Cobertura').value).toBe(0);
    expect(decimalProblem('1', SKY_LIMITS.cloudDensityMin, SKY_LIMITS.cloudDensityMax, 'Cobertura').value).toBe(1);
    expect(decimalProblem('1,1', SKY_LIMITS.cloudDensityMin, SKY_LIMITS.cloudDensityMax, 'Cobertura').value).toBeNull();
    expect(decimalProblem('0,5', SKY_LIMITS.cloudVarietyMin, SKY_LIMITS.cloudVarietyMax, 'Variedade').value).toBe(0.5);
    expect(decimalProblem('-0,1', SKY_LIMITS.cloudCirrusMin, SKY_LIMITS.cloudCirrusMax, 'Cirros').value).toBeNull();
    expect(decimalProblem('200', SKY_LIMITS.cloudBaseHeightMin, SKY_LIMITS.cloudBaseHeightMax, 'Base').value).toBe(200);
    expect(decimalProblem('5000', SKY_LIMITS.cloudBaseHeightMin, SKY_LIMITS.cloudBaseHeightMax, 'Base').value).toBe(5000);
    expect(decimalProblem('199', SKY_LIMITS.cloudBaseHeightMin, SKY_LIMITS.cloudBaseHeightMax, 'Base').value).toBeNull();
    expect(decimalProblem('5001', SKY_LIMITS.cloudBaseHeightMin, SKY_LIMITS.cloudBaseHeightMax, 'Base').value).toBeNull();
    expect(decimalProblem('100', SKY_LIMITS.cloudThicknessMin, SKY_LIMITS.cloudThicknessMax, 'Espessura').value).toBe(100);
    expect(decimalProblem('3000', SKY_LIMITS.cloudThicknessMin, SKY_LIMITS.cloudThicknessMax, 'Espessura').value).toBe(3000);
    expect(decimalProblem('99', SKY_LIMITS.cloudThicknessMin, SKY_LIMITS.cloudThicknessMax, 'Espessura').value).toBeNull();
    expect(decimalProblem('-20000', SKY_LIMITS.cloudOffsetMin, SKY_LIMITS.cloudOffsetMax, 'Deslocamento').value).toBe(-20000);
    expect(decimalProblem('20000', SKY_LIMITS.cloudOffsetMin, SKY_LIMITS.cloudOffsetMax, 'Deslocamento').value).toBe(20000);
    expect(decimalProblem('20001', SKY_LIMITS.cloudOffsetMin, SKY_LIMITS.cloudOffsetMax, 'Deslocamento').value).toBeNull();
  });

  it('vento: força [0,1] e direção 0…360°', () => {
    expect(decimalProblem('0', SKY_LIMITS.windStrengthMin, SKY_LIMITS.windStrengthMax, 'Força').value).toBe(0);
    expect(decimalProblem('1', SKY_LIMITS.windStrengthMin, SKY_LIMITS.windStrengthMax, 'Força').value).toBe(1);
    expect(decimalProblem('1,5', SKY_LIMITS.windStrengthMin, SKY_LIMITS.windStrengthMax, 'Força').value).toBeNull();
    expect(decimalProblem('0', SKY_LIMITS.windDirectionMin, SKY_LIMITS.windDirectionMax, 'Direção').value).toBe(0);
    expect(decimalProblem('360', SKY_LIMITS.windDirectionMin, SKY_LIMITS.windDirectionMax, 'Direção').value).toBe(360);
    expect(decimalProblem('361', SKY_LIMITS.windDirectionMin, SKY_LIMITS.windDirectionMax, 'Direção').value).toBeNull();
  });

  it('névoa: densidade [0,1], altura 1…500 m e passos 0 ou 8…96', () => {
    expect(decimalProblem('0', SKY_LIMITS.fogDensityMin, SKY_LIMITS.fogDensityMax, 'Densidade').value).toBe(0);
    expect(decimalProblem('1', SKY_LIMITS.fogDensityMin, SKY_LIMITS.fogDensityMax, 'Densidade').value).toBe(1);
    expect(decimalProblem('1,2', SKY_LIMITS.fogDensityMin, SKY_LIMITS.fogDensityMax, 'Densidade').value).toBeNull();
    expect(decimalProblem('1', SKY_LIMITS.fogHeightMin, SKY_LIMITS.fogHeightMax, 'Altura').value).toBe(1);
    expect(decimalProblem('500', SKY_LIMITS.fogHeightMin, SKY_LIMITS.fogHeightMax, 'Altura').value).toBe(500);
    expect(decimalProblem('0', SKY_LIMITS.fogHeightMin, SKY_LIMITS.fogHeightMax, 'Altura').value).toBeNull();
    expect(decimalProblem('501', SKY_LIMITS.fogHeightMin, SKY_LIMITS.fogHeightMax, 'Altura').value).toBeNull();
    expect(fogStepsProblem(0)).toBeNull();
    expect(fogStepsProblem(8)).toBeNull();
    expect(fogStepsProblem(96)).toBeNull();
    expect(fogStepsProblem(7)).not.toBeNull();
    expect(fogStepsProblem(97)).not.toBeNull();
    expect(fogStepsProblem(12.5)).not.toBeNull();
  });

  it('lua e estrelas: intensidade 0…2, tamanho 0,5…5 e brilho 0…3', () => {
    expect(decimalProblem('0', SKY_LIMITS.moonIntensityMin, SKY_LIMITS.moonIntensityMax, 'Lua').value).toBe(0);
    expect(decimalProblem('2', SKY_LIMITS.moonIntensityMin, SKY_LIMITS.moonIntensityMax, 'Lua').value).toBe(2);
    expect(decimalProblem('2,1', SKY_LIMITS.moonIntensityMin, SKY_LIMITS.moonIntensityMax, 'Lua').value).toBeNull();
    expect(decimalProblem('0,5', SKY_LIMITS.moonSizeMin, SKY_LIMITS.moonSizeMax, 'Tamanho').value).toBe(0.5);
    expect(decimalProblem('5', SKY_LIMITS.moonSizeMin, SKY_LIMITS.moonSizeMax, 'Tamanho').value).toBe(5);
    expect(decimalProblem('0,4', SKY_LIMITS.moonSizeMin, SKY_LIMITS.moonSizeMax, 'Tamanho').value).toBeNull();
    expect(decimalProblem('0', SKY_LIMITS.starBrightnessMin, SKY_LIMITS.starBrightnessMax, 'Estrelas').value).toBe(0);
    expect(decimalProblem('3', SKY_LIMITS.starBrightnessMin, SKY_LIMITS.starBrightnessMax, 'Estrelas').value).toBe(3);
    expect(decimalProblem('3,1', SKY_LIMITS.starBrightnessMin, SKY_LIMITS.starBrightnessMax, 'Estrelas').value).toBeNull();
  });

  it('W59 — raios de sol: intensidade 0…1 (0,5 = padrão), sem clamp', () => {
    expect(RENDER_VOLUMETRIC_LIMITS).toEqual({ intensityMin: 0, intensityMax: 1 });
    expect(decimalProblem('0', RENDER_VOLUMETRIC_LIMITS.intensityMin, RENDER_VOLUMETRIC_LIMITS.intensityMax, 'Raios').value).toBe(0);
    expect(decimalProblem('0,5', RENDER_VOLUMETRIC_LIMITS.intensityMin, RENDER_VOLUMETRIC_LIMITS.intensityMax, 'Raios').value).toBe(0.5);
    expect(decimalProblem('1', RENDER_VOLUMETRIC_LIMITS.intensityMin, RENDER_VOLUMETRIC_LIMITS.intensityMax, 'Raios').value).toBe(1);
    expect(decimalProblem('1,1', RENDER_VOLUMETRIC_LIMITS.intensityMin, RENDER_VOLUMETRIC_LIMITS.intensityMax, 'Raios').value).toBeNull();
  });

  it('as constantes de faixa são as do schema (valores literais)', () => {
    expect(SKY_LIMITS.cloudBaseHeightMin).toBe(200);
    expect(SKY_LIMITS.cloudBaseHeightMax).toBe(5000);
    expect(SKY_LIMITS.cloudThicknessMin).toBe(100);
    expect(SKY_LIMITS.cloudThicknessMax).toBe(3000);
    expect(SKY_LIMITS.cloudOffsetMin).toBe(-20000);
    expect(SKY_LIMITS.cloudOffsetMax).toBe(20000);
    expect(SKY_LIMITS.fogStepsAuto).toBe(0);
    expect(SKY_LIMITS.fogStepsMin).toBe(8);
    expect(SKY_LIMITS.fogStepsMax).toBe(96);
    expect(SKY_LIMITS.moonSizeMin).toBe(0.5);
    expect(SKY_LIMITS.moonSizeMax).toBe(5);
    expect(SKY_LIMITS.starBrightnessMax).toBe(3);
  });
});

describe('W20b — restaurar e contagem', () => {
  it('reset da seção volta aos padrões do schema (valores literais)', () => {
    expect(sectionResetPatch('atmosphere')).toEqual({
      atmosphere: {
        clouds: { auto: false, density: 0.4, variety: 0.5, cirrus: 0.3, baseHeight: 1200, thickness: 800, offsetX: 0, offsetZ: 0 },
        wind: { strength: 0.3, direction: 0 },
        fog: { density: 0, height: 50, steps: 0 },
        sun: { moonIntensity: 1, moonSize: 1, starBrightness: 1 },
        volumetric: { enabled: true, intensity: 0.5 },
      },
    });
  });

  it('conta nuvens, vento, névoa e lua/estrelas alterados — a intensidade do sol não entra', () => {
    const alterado = {
      ...props().render,
      atmosphere: {
        ...DEFAULT_RENDER_ATMOSPHERE,
        clouds: { ...DEFAULT_RENDER_ATMOSPHERE.clouds, density: 0.7 },
        wind: { ...DEFAULT_RENDER_ATMOSPHERE.wind, direction: 90 },
        fog: { ...DEFAULT_RENDER_ATMOSPHERE.fog, steps: 16 },
        sun: { ...DEFAULT_RENDER_SUN, starBrightness: 2 },
      },
    };
    expect(changedInProjectSection(alterado, 'atmosphere')).toBe(4);
    expect(changedInProjectSection(props().render, 'atmosphere')).toBe(0);
    const comSol = {
      ...props().render,
      atmosphere: { ...DEFAULT_RENDER_ATMOSPHERE, sun: { ...DEFAULT_RENDER_SUN, intensity: 1.5 } },
    };
    expect(changedInProjectSection(comSol, 'atmosphere')).toBe(0);
    expect(changedInProjectSection(comSol, 'sun')).toBe(1);

    const comVolumetric = {
      ...props().render,
      atmosphere: { ...DEFAULT_RENDER_ATMOSPHERE, volumetric: { enabled: false, intensity: 0.75 } },
    };
    expect(changedInProjectSection(comVolumetric, 'atmosphere'), 'interruptor e intensidade contam').toBe(2);
  });

  it('o resumo do cabeçalho mostra nuvens, vento e névoa em %', () => {
    expect(skySummary(DEFAULT_RENDER_ATMOSPHERE)).toBe('nuvens 40 % · vento 30 % · névoa 0 %');
  });
});

describe('W20b — markup da seção', () => {
  it('a seção fica habilitada na aba Céu, depois do Sol e antes das Sombras', () => {
    const markup = html();
    const chunk = sectionOf(markup, 'atmosphere');
    expect(chunk).toContain('data-enabled="true"');
    expect(chunk).toContain('Céu e atmosfera');
    expect(chunk).toContain('nuvens 40 % · vento 30 % · névoa 0 %');
    const ordem = ['sun', 'atmosphere', 'shadows', 'ground'].map((id) => markup.indexOf(`data-section="${id}"`));
    expect(ordem.every((posicao) => posicao >= 0)).toBe(true);
    expect([...ordem].sort((a, b) => a - b)).toEqual(ordem);
  });

  it('todo campo tem id, rótulo, dica, restaurar e `data-field` (nenhum campo sem chave)', () => {
    const chunk = sectionOf(html(), 'atmosphere');
    const chaves = [...chunk.matchAll(/data-field="([^"]+)"/g)].map((match) => match[1]);
    expect(chaves).toEqual([...CAMPOS]);
    for (const id of CAMPOS) {
      expect(chunk).toContain(`id="${id}"`);
      expect(chunk).toContain(`for="${id}"`);
      expect(chunk).toContain(`id="${id}-detalhe"`);
    }
    const blocos = chunk.split('data-field="').slice(1);
    expect(blocos).toHaveLength(18);
    for (const bloco of blocos) {
      expect(bloco).toContain('class="rp-reset"');
      expect(bloco).toContain('class="rp-hint"');
    }
    for (const grupo of ['clouds', 'wind', 'fog', 'night', 'volumetric']) {
      expect(chunk).toContain(`data-group="${grupo}"`);
    }
  });

  it('W59 — Raios de sol: interruptor e deslizador com dica; com o efeito desligado o deslizador fica desabilitado', () => {
    const chunk = sectionOf(html(), 'atmosphere');
    expect(chunk).toMatch(/id="rp-sky-volumetric-enabled"[^>]*type="checkbox"/);
    expect(chunk).toMatch(/id="rp-sky-volumetric-enabled"[^>]*checked/);
    expect(chunk).toMatch(/id="rp-sky-volumetric-intensity"[^>]*value="0.5"/);
    expect(chunk).toMatch(/id="rp-sky-volumetric-intensity-range"[^>]*type="range"/);
    expect(chunk).toMatch(/id="rp-sky-volumetric-intensity-range"[^>]*min="0"[^>]*max="1"/);
    expect(chunk).toContain('50 % usa a densidade padrão; 0 desliga o efeito e 100 % dobra a densidade.');

    const desligado = sectionOf(
      html({
        render: {
          ...props().render,
          atmosphere: { ...DEFAULT_RENDER_ATMOSPHERE, volumetric: { ...DEFAULT_RENDER_VOLUMETRIC, enabled: false } },
        },
      }),
      'atmosphere',
    );
    expect(desligado).not.toMatch(/id="rp-sky-volumetric-enabled"[^>]*checked/);
    expect(desligado).toMatch(/id="rp-sky-volumetric-intensity"[^>]*disabled/);
    expect(desligado).toContain('Ligue os raios de sol para ajustar a intensidade.');
  });

  it('o interruptor de clima automático aparece no Básico e reflete o valor do projeto', () => {
    const basico = sectionOf(html({ ui: { ...DEFAULT_PANEL_UI, advanced: false, activeTab: 'sky', openSections: ['atmosphere'] } }), 'atmosphere');
    expect(basico).toMatch(/id="rp-sky-cloud-auto"[^>]*type="checkbox"/);
    expect(basico).not.toMatch(/id="rp-sky-cloud-auto"[^>]*checked/);

    const ligado = sectionOf(
      html({
        render: {
          ...props().render,
          atmosphere: { ...DEFAULT_RENDER_ATMOSPHERE, clouds: { ...DEFAULT_RENDER_ATMOSPHERE.clouds, auto: true } },
        },
      }),
      'atmosphere',
    );
    expect(ligado).toMatch(/id="rp-sky-cloud-auto"[^>]*checked/);
  });

  it('faixas aparecem no markup e cada campo tem restaurar próprio', () => {
    const chunk = sectionOf(html(), 'atmosphere');
    expect(chunk).toMatch(/id="rp-sky-cloud-base-height"[^>]*value="1200"/);
    expect(chunk).toMatch(/id="rp-sky-star-brightness"[^>]*value="1"/);
    expect(chunk).toContain('aria-label="Restaurar Altura da base"');
    expect(chunk).toContain('aria-label="Restaurar Direção do vento"');
    expect(chunk).toContain('aria-label="Restaurar Tamanho da lua"');
    expect(chunk).toContain('<span class="rp-unit">m</span>');
    expect(chunk).toContain('<span class="rp-unit">°</span>');
    expect(chunk).toContain('<span class="rp-scope">projeto</span>');
  });

  it('Básico esconde geometria das nuvens e a névoa; Avançado revela', () => {
    const basico = sectionOf(html({ ui: { ...DEFAULT_PANEL_UI, advanced: false, activeTab: 'sky', openSections: ['atmosphere'] } }), 'atmosphere');
    for (const id of ['rp-sky-cloud-base-height', 'rp-sky-cloud-offset-x', 'rp-sky-fog-density', 'rp-sky-fog-steps']) {
      expect(basico).not.toContain(id);
    }
    for (const id of ['rp-sky-cloud-density', 'rp-sky-wind-direction', 'rp-sky-moon-size']) {
      expect(basico).toContain(id);
    }
    const avancado = sectionOf(html(), 'atmosphere');
    for (const id of ['rp-sky-cloud-base-height', 'rp-sky-cloud-offset-x', 'rp-sky-fog-density', 'rp-sky-fog-steps']) {
      expect(avancado).toContain(`id="${id}"`);
    }
  });

  it('readOnly desabilita os campos com motivo e não desenha restaurar', () => {
    const markup = html({ readOnly: true });
    const chunk = sectionOf(markup, 'atmosphere');
    for (const id of ['rp-sky-cloud-density', 'rp-sky-wind-strength', 'rp-sky-fog-steps', 'rp-sky-moon-intensity']) {
      expect(chunk).toMatch(new RegExp(`id="${id}"[^>]*disabled`));
    }
    expect(chunk).not.toContain('aria-label="Restaurar Cobertura de nuvens"');
    expect(markup).toContain('Configuração de uma versão mais nova: somente leitura.');
  });

  it('abrir a seção não grava no projeto nem na sessão', () => {
    const p = props();
    renderToStaticMarkup(createElement(RenderPanel, p));
    expect(p.onProject).not.toHaveBeenCalled();
    expect(p.onSession).not.toHaveBeenCalled();
    expect(p.onPreview).not.toHaveBeenCalled();
  });

  it('a seção isolada recebe o advindo do painel (sem props obrigatórias além da atmosfera)', () => {
    const markup = renderToStaticMarkup(
      createElement(CeuSection, { atmosphere: DEFAULT_RENDER_ATMOSPHERE, onCommit: vi.fn() }),
    );
    expect(markup).toContain('data-field="rp-sky-cloud-density"');
    expect(markup).not.toContain('data-field="rp-sky-fog-density"');
  });
});

describe('W20b — chaves i18n nos sete idiomas', () => {
  const DICS: Record<string, Record<string, string>> = {
    pt: PT_RENDER as unknown as Record<string, string>,
    en: EN_RENDER as unknown as Record<string, string>,
    es: ES_RENDER as unknown as Record<string, string>,
    de: DE_RENDER as unknown as Record<string, string>,
    fr: FR_RENDER as unknown as Record<string, string>,
    it: IT_RENDER as unknown as Record<string, string>,
    pl: PL_RENDER as unknown as Record<string, string>,
  };
  const CHAVES = [
    'render.section.atmosphere',
    'render.reset.atmosphere',
    'render.sky.group.clouds',
    'render.sky.group.wind',
    'render.sky.group.fog',
    'render.sky.group.night',
    'render.sky.summary',
    'render.sky.clouds.auto',
    'render.sky.clouds.auto.hint',
    'render.sky.clouds.density',
    'render.sky.clouds.density.hint',
    'render.sky.clouds.variety',
    'render.sky.clouds.variety.hint',
    'render.sky.clouds.cirrus',
    'render.sky.clouds.cirrus.hint',
    'render.sky.clouds.baseHeight',
    'render.sky.clouds.baseHeight.hint',
    'render.sky.clouds.thickness',
    'render.sky.clouds.thickness.hint',
    'render.sky.clouds.offsetX',
    'render.sky.clouds.offsetX.hint',
    'render.sky.clouds.offsetZ',
    'render.sky.clouds.offsetZ.hint',
    'render.sky.wind.strength',
    'render.sky.wind.strength.hint',
    'render.sky.wind.direction',
    'render.sky.wind.direction.hint',
    'render.sky.fog.density',
    'render.sky.fog.density.hint',
    'render.sky.fog.height',
    'render.sky.fog.height.hint',
    'render.sky.fog.steps',
    'render.sky.fog.steps.hint',
    'render.sky.fog.steps.error',
    'render.sky.moon.intensity',
    'render.sky.moon.intensity.hint',
    'render.sky.moon.size',
    'render.sky.moon.size.hint',
    'render.sky.stars.brightness',
    'render.sky.stars.brightness.hint',
    'render.undo.cloudAuto',
    'render.undo.resetCloudAuto',
    'render.undo.cloudDensity',
    'render.undo.resetCloudDensity',
    'render.undo.cloudVariety',
    'render.undo.resetCloudVariety',
    'render.undo.cloudCirrus',
    'render.undo.resetCloudCirrus',
    'render.undo.cloudBaseHeight',
    'render.undo.resetCloudBaseHeight',
    'render.undo.cloudThickness',
    'render.undo.resetCloudThickness',
    'render.undo.cloudOffsetX',
    'render.undo.resetCloudOffsetX',
    'render.undo.cloudOffsetZ',
    'render.undo.resetCloudOffsetZ',
    'render.undo.windStrength',
    'render.undo.resetWindStrength',
    'render.undo.windDirection',
    'render.undo.resetWindDirection',
    'render.undo.fogDensity',
    'render.undo.resetFogDensity',
    'render.undo.fogHeight',
    'render.undo.resetFogHeight',
    'render.undo.fogSteps',
    'render.undo.resetFogSteps',
    'render.undo.moonIntensity',
    'render.undo.resetMoonIntensity',
    'render.undo.moonSize',
    'render.undo.resetMoonSize',
    'render.undo.starBrightness',
    'render.undo.resetStarBrightness',
    'render.sky.group.volumetric',
    'render.sky.volumetric.enabled',
    'render.sky.volumetric.enabled.hint',
    'render.sky.volumetric.intensity',
    'render.sky.volumetric.intensity.hint',
    'render.sky.volumetric.disabled',
    'render.undo.volumetricEnabled',
    'render.undo.resetVolumetricEnabled',
    'render.undo.volumetricIntensity',
    'render.undo.resetVolumetricIntensity',
  ];

  it('todas as chaves existem e têm valor nos sete idiomas', () => {
    for (const chave of CHAVES) {
      for (const [lang, dic] of Object.entries(DICS)) {
        expect(dic[chave], `${lang}/${chave}`).toBeTruthy();
      }
    }
  });

  it('valores literais conferidos na mão', () => {
    expect(t('pt', 'render.section.atmosphere')).toBe('Céu e atmosfera');
    expect(t('en', 'render.sky.group.clouds')).toBe('Clouds');
    expect(t('es', 'render.sky.fog.density')).toBe('Densidad de la niebla');
    expect(t('de', 'render.sky.wind.strength')).toBe('Windstärke');
    expect(t('fr', 'render.sky.moon.size')).toBe('Taille de la lune');
    expect(t('it', 'render.sky.stars.brightness')).toBe('Luminosità delle stelle');
    expect(t('pl', 'render.undo.resetFogSteps')).toBe('Przywróć kroki mgły');
    expect(t('pt', 'render.sky.summary', { clouds: '40 %', wind: '30 %', fog: '0 %' })).toBe(
      'nuvens 40 % · vento 30 % · névoa 0 %',
    );
    expect(t('pt', 'render.sky.group.volumetric')).toBe('Raios de sol');
    expect(t('en', 'render.sky.group.volumetric')).toBe('Sun rays');
    expect(t('de', 'render.sky.volumetric.intensity')).toBe('Strahlintensität');
    expect(t('pl', 'render.undo.resetVolumetricIntensity')).toBe('Przywróć intensywność promieni słońca');
  });
});
