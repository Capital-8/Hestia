/**
 * Testes do painel Render (F1.15) — estrutura, fases, teclado, gesto único e “abrir não grava”.
 *
 * O repositório roda no ambiente `node` (sem DOM) e o `vitest.config.ts` só coleta `*.test.ts`, então a
 * verificação de markup usa `react-dom/server`: o que interessa aqui é o contrato público (seções,
 * `aria-*`, motivos, escopo e callbacks), não pixels. A extensão `.tsx` do card não roda neste repo.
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
import { RenderPanel, DEFAULT_PANEL_UI, nextOpenSections, panelBlockReason, type RenderPanelProps } from './RenderPanel.tsx';
import { DEFAULT_PANEL_SESSION } from './QualitySection.tsx';
import { FUTURE_SECTIONS } from './RenderSection.tsx';
import { createFieldTransaction, createPreviewScheduler, PREVIEW_DEBOUNCE_MS } from './commit.ts';

const props = (over: Partial<RenderPanelProps> = {}): RenderPanelProps => ({
  render: {
    output: { ...DEFAULT_RENDER_OUTPUT, dir: '/home/projeto/Renderizacoes' },
    quality: { ...DEFAULT_PROJECT_RENDER_QUALITY },
    shadows: { ...DEFAULT_RENDER_SHADOWS },
    ground: { ...DEFAULT_RENDER_GROUND },
    atmosphere: { ...DEFAULT_RENDER_ATMOSPHERE },
  },
  session: { ...DEFAULT_PANEL_SESSION },
  status: { state: 'preview', backend: 'ready', message: '1080p · 30 fps' },
  capabilities: { limits: RENDER_DESKTOP_LIMITS, outputDir: true },
  ui: { ...DEFAULT_PANEL_UI },
  onProject: vi.fn(),
  onSession: vi.fn(),
  onPreview: vi.fn(),
  onUi: vi.fn(),
  onResetSection: vi.fn(),
  onResetAll: vi.fn(),
  ...over,
});

const html = (over: Partial<RenderPanelProps> = {}): string => renderToStaticMarkup(createElement(RenderPanel, props(over)));

/** Trecho de uma seção, para conferir o que está (ou não) dentro dela. */
const sectionOf = (markup: string, id: string): string => {
  const start = markup.indexOf(`data-section="${id}"`);
  if (start < 0) return '';
  const next = markup.indexOf('data-section="', start + 1);
  return markup.slice(start, next < 0 ? undefined : next);
};

/** Markup do `<button>` com este `aria-label` (vazio se não existir). */
const buttonOf = (markup: string, label: string): string => {
  const start = markup.indexOf(`aria-label="${label}"`);
  if (start < 0) return '';
  return markup.slice(start, markup.indexOf('</button>', start));
};

describe('estrutura e fases do painel em abas', () => {
  it('renderiza coluna de 6 abas com ícones, começa em Qualidade e alterna para Saída', () => {
    const qualityTab = html();
    expect(qualityTab).toContain('role="tablist"');
    expect(qualityTab).toContain('aria-orientation="vertical"');
    for (const id of ['quality', 'sky', 'lighting', 'materials', 'scenes', 'output']) {
      expect(qualityTab).toContain(`data-tab="${id}"`);
    }
    expect(qualityTab).toContain('data-section="quality" data-enabled="true"');
    expect(qualityTab).not.toContain('data-section="output"');

    const outputTab = html({ ui: { ...DEFAULT_PANEL_UI, activeTab: 'output' } });
    expect(outputTab).toContain('data-section="output" data-enabled="true"');
    expect(outputTab).not.toContain('data-section="quality"');
    expect(FUTURE_SECTIONS).toEqual([]);
  });

  it('abrir a view não chama escrita de projeto, de sessão nem de prévia', () => {
    const p = props();
    renderToStaticMarkup(createElement(RenderPanel, p));
    expect(p.onProject).not.toHaveBeenCalled();
    expect(p.onSession).not.toHaveBeenCalled();
    expect(p.onPreview).not.toHaveBeenCalled();
    expect(p.onResetAll).not.toHaveBeenCalled();
  });

  it('aba inativa não renderiza suas seções no DOM (somente o tabpanel ativo)', () => {
    const markup = html({ ui: { advanced: false, activeTab: 'sky', openSections: [] } });
    expect(markup).not.toContain('id="rp-preview"');
    expect(markup).not.toContain('id="rp-width"');
    expect(markup).toContain('data-section="sun"');
    expect(markup).toContain('aria-selected="true"');
  });

  it('aba ativa mostra escopo projeto/sessão e resumo em Saída com o preset efetivo', () => {
    const q = html();
    expect(q).toContain('>sessão<');
    expect(q).toContain('>projeto<');
    const out = html({ ui: { ...DEFAULT_PANEL_UI, activeTab: 'output' } });
    expect(out).toContain('1920×1080 · 16:9 · Captura · PNG · 32 amostras · 2,1 MP'); // premissa atualizada: liberado pelo dono 11/12
  });

  it('Avançado revela TAA, maxFps, alpha e mantém o Básico sem controles mortos', () => {
    const basico = html();
    expect(basico).not.toContain('id="rp-max-fps"');
    expect(basico).not.toContain('id="rp-preview-scale"');
    expect(basico).not.toContain('data-section="camera"');

    const avancadoQ = html({ ui: { advanced: true, activeTab: 'quality', openSections: [] } });
    expect(avancadoQ).toContain('id="rp-max-fps"');
    expect(avancadoQ).not.toContain('id="rp-preview-scale"');
    expect(avancadoQ).not.toContain('data-field="rp-rt-gi"');
    expect(avancadoQ).not.toContain('Ray tracing / GI');
    expect(avancadoQ).toContain('aria-pressed="true"');
    expect(avancadoQ).toContain('data-section="camera"');

    const basicoOut = html({ ui: { advanced: false, activeTab: 'output', openSections: [] } });
    expect(basicoOut).not.toContain('id="rp-alpha"');
    const avancadoOut = html({ ui: { advanced: true, activeTab: 'output', openSections: [] } });
    expect(avancadoOut).toContain('id="rp-alpha"');
    expect(avancadoOut).not.toContain('data-field="rp-layers"');
    expect(avancadoOut).not.toContain('data-field="rp-jpeg"');
  });
});

describe('teclado e estado desabilitado', () => {
  it('todo botão tem type="button", controles do tabpanel sem tabindex=-1 e roving tabindex na lista de abas', () => {
    const markup = html({ ui: { advanced: true, activeTab: 'quality', openSections: [] } });
    expect(markup).not.toMatch(/<button(?![^>]*type="button")/);
    const panelStart = markup.indexOf('role="tabpanel"');
    expect(panelStart).toBeGreaterThan(-1);
    expect(markup.slice(panelStart)).not.toContain('tabindex="-1"');
    expect(markup).toContain('aria-label="Restaurar aba Qualidade e Imagem"');
    const outMarkup = html({ ui: { advanced: true, activeTab: 'output', openSections: [] } });
    expect(outMarkup).toContain('aria-label="Restaurar Largura"');
  });

  it('backend ausente desabilita campos com motivo, mas as abas continuam navegáveis', () => {
    const markup = html({ status: { state: 'idle', backend: 'absent', message: 'Sem sidecar' } });
    expect(markup).toContain('Renderizador indisponível.');
    expect(markup).toContain('id="rp-preview"');
    expect(markup).toMatch(/id="rp-preview"[^>]*disabled/);
    expect(markup).toContain('data-section="quality" data-enabled="true"');
  });

  it('captura em andamento e versão futura bloqueiam o painel com explicação', () => {
    expect(panelBlockReason({ state: 'rendering-still', backend: 'ready', message: '' })).toBe('Captura em andamento.');
    expect(panelBlockReason({ state: 'preview', backend: 'ready', message: '' }, true)).toContain('somente leitura');
    expect(panelBlockReason({ state: 'preview', backend: 'ready', message: '' })).toBeNull();
  });

  it('alternar seção muda só o estado de UI e preserva a ordem de abertura', () => {
    expect(nextOpenSections(['quality', 'output'], 'output')).toEqual(['quality']);
    expect(nextOpenSections(['quality'], 'output')).toEqual(['quality', 'output']);
  });

  it('A1 — com painel bloqueado, reset da aba e reset total ficam desabilitados', () => {
    const blocked = [
      html({ readOnly: true }),
      html({ status: { state: 'rendering-still', backend: 'ready', message: 'Captura em andamento.' } }),
    ];
    for (const markup of blocked) {
      for (const label of ['Restaurar aba Qualidade e Imagem', 'Restaurar todos os settings do render']) {
        const button = buttonOf(markup, label);
        expect(button).not.toBe('');
        expect(button).toContain('disabled');
        expect(button).toContain('aria-disabled="true"');
      }
    }
    const enabled = buttonOf(html(), 'Restaurar aba Qualidade e Imagem');
    expect(enabled).not.toBe('');
    expect(enabled).not.toContain('disabled');
  });
});

describe('um gesto = um comando', () => {
  it('várias mudanças do mesmo campo geram um único commit, com o último valor', () => {
    const commit = vi.fn();
    const gesture = createFieldTransaction<number>(commit);
    for (const value of [1900, 1910, 1920, 1930, 1940]) gesture.change(value);
    expect(commit).not.toHaveBeenCalled();
    expect(gesture.pending()).toBe(1940);
    expect(gesture.end()).toBe(true);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith(1940);
    expect(gesture.end()).toBe(false);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('cancelar (Esc) não grava nada', () => {
    const commit = vi.fn();
    const gesture = createFieldTransaction<number>(commit);
    gesture.change(3840);
    gesture.cancel();
    expect(gesture.end()).toBe(false);
    expect(commit).not.toHaveBeenCalled();
  });

  it('a prévia é adiada 80 ms, envia só o último valor e respeita ≤20 envios/s', () => {
    vi.useFakeTimers();
    try {
      const emit = vi.fn();
      const scheduler = createPreviewScheduler<number>(emit);
      scheduler.push(1);
      scheduler.push(2);
      vi.advanceTimersByTime(PREVIEW_DEBOUNCE_MS - 1);
      expect(emit).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(emit).toHaveBeenCalledTimes(1);
      expect(emit).toHaveBeenLastCalledWith(2);

      // Um segundo envio logo depois espera o intervalo mínimo de 50 ms (20/s), sem perder o valor novo.
      vi.advanceTimersByTime(1);
      scheduler.push(3);
      scheduler.flush();
      expect(emit).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(49);
      expect(emit).toHaveBeenCalledTimes(2);
      expect(emit).toHaveBeenLastCalledWith(3);
      scheduler.cancel();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Qualidade — subgrupo Arestas arredondadas (W69)', () => {
  const withEdges = (enabled: boolean, radiusMm: number): string =>
    html({
      render: {
        ...props().render,
        quality: { ...DEFAULT_PROJECT_RENDER_QUALITY, edges: { enabled, radiusMm } },
      },
    });

  it('mostra o subgrupo e os dois campos na seção Qualidade', () => {
    const chunk = sectionOf(withEdges(true, 12), 'quality');
    expect(chunk).toContain('data-group="edges"');
    expect(chunk).toContain('Arestas arredondadas');
    expect(chunk).toContain('id="rp-edges-enabled"');
    expect(chunk).toContain('id="rp-edges-radius"');
    expect(chunk).toContain('value="12"');
  });

  it('com o efeito desligado o raio fica desabilitado com o motivo', () => {
    const chunk = sectionOf(withEdges(false, 5), 'quality');
    expect(chunk).toContain('id="rp-edges-enabled"');
    expect(chunk).toContain('Ligue &quot;Arredondar arestas&quot; para ajustar o raio.');
    // O trilho e o número do raio nascem desabilitados enquanto o liga/desliga está em falso.
    const radius = chunk.slice(chunk.indexOf('id="rp-edges-radius"'));
    expect(radius.slice(0, radius.indexOf('rp-unit')).includes('disabled')).toBe(true);
  });
});

describe('Qualidade — subgrupo Refino em repouso (G-repouso / G-pathtrace)', () => {
  const withIdle = (enabled: boolean, maxLevel: 'preview' | 'high' | 'capture' | 'pathtrace'): string =>
    html({
      render: {
        ...props().render,
        quality: { ...DEFAULT_PROJECT_RENDER_QUALITY, idleRefinement: { enabled, maxLevel } },
      },
    });

  it('mostra o subgrupo ligado por padrão até Captura e mantém path tracing fora da prévia padrão', () => {
    const chunk = sectionOf(html(), 'quality');
    expect(chunk).toContain('data-group="idle-refinement"');
    expect(chunk).toContain('Refino em repouso');
    expect(chunk).toContain('id="rp-idle-refinement-enabled"');
    expect(chunk).toContain('id="rp-idle-refinement-max-level"');
    expect(chunk).toContain('Captura');
    expect(chunk).not.toContain('value="pathtrace"');
    const pathtraceHtml = sectionOf(withIdle(true, 'pathtrace'), 'quality');
    expect(pathtraceHtml).toContain('value="pathtrace"');
  });

  it('com o refino desligado o seletor de nível máximo fica desabilitado com o motivo', () => {
    const chunk = sectionOf(withIdle(false, 'high'), 'quality');
    expect(chunk).toContain('Ligue &quot;Refino em repouso&quot; para escolher o nível máximo.');
    const select = chunk.slice(chunk.indexOf('id="rp-idle-refinement-max-level"'));
    expect(select.slice(0, select.indexOf('</select>')).includes('disabled')).toBe(true);
  });

  it('mostra o controle de resolução de render em movimento (50–100 %, padrão 50 %)', () => {
    const chunk = sectionOf(html(), 'quality');
    expect(chunk).toContain('id="rp-moving-render-scale"');
    expect(chunk).toContain('Resolução de render em movimento');
    expect(chunk).toContain('value="50"');
  });
});

describe('Qualidade — subgrupo Nitidez (W76)', () => {
  const withSharpness = (enabled: boolean, strength: number): string =>
    html({
      render: {
        ...props().render,
        quality: { ...DEFAULT_PROJECT_RENDER_QUALITY, sharpness: { enabled, strength } },
      },
    });

  it('mostra o subgrupo e os dois campos na seção Qualidade', () => {
    const chunk = sectionOf(withSharpness(true, 0.6), 'quality');
    expect(chunk).toContain('data-group="sharpness"');
    expect(chunk).toContain('Nitidez');
    expect(chunk).toContain('id="rp-sharpness-enabled"');
    expect(chunk).toContain('id="rp-sharpness-strength"');
    expect(chunk).toContain('value="0.6"');
  });

  it('com o efeito desligado a força fica desabilitada com o motivo', () => {
    const chunk = sectionOf(withSharpness(false, 0.4), 'quality');
    expect(chunk).toContain('id="rp-sharpness-enabled"');
    expect(chunk).toContain('Ligue &quot;Nitidez adaptativa&quot; para ajustar a força.');
    const strength = chunk.slice(chunk.indexOf('id="rp-sharpness-strength"'));
    expect(strength.slice(0, strength.indexOf('rp-unit')).includes('disabled')).toBe(true);
  });
});
