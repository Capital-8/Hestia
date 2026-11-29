/**
 * Limites de saída e recursos não anunciados (F1.15) — `T-V1-009` e `T-V1-051`.
 *
 * `T-V1-009`: valor inválido/fora do limite vira erro e **não** é aproximado (sem clamp).
 * `T-V1-051`: recurso que o host não anunciou aparece desabilitado, com motivo e fase.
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
  RENDER_WEB_LIMITS,
} from '@hestia/model';
import {
  F1_FORMATS,
  MIN_OUTPUT_SIDE,
  announcedFormats,
  formatOptions,
  formatProblem,
  outputProblem,
  parseOutputSide,
  resetFormats,
  resolutionPresetOf,
  samplesProblem,
  sideProblem,
  toggleFormat,
  visibleFormats,
} from './limits.ts';
import { OutputSection, outputDirProblem } from './OutputSection.tsx';
import { RenderPanel, DEFAULT_PANEL_UI, type RenderPanelProps } from './RenderPanel.tsx';
import { DEFAULT_PANEL_SESSION } from './QualitySection.tsx';

describe('T-V1-009 — saída inválida não aplica e não faz clamp', () => {
  it('lê apenas inteiros e devolve null sem arredondar texto inválido', () => {
    expect(parseOutputSide('1920')).toBe(1920);
    expect(parseOutputSide(' 3840 ')).toBe(3840);
    expect(parseOutputSide('19,2')).toBeNull();
    expect(parseOutputSide('1920.5')).toBeNull();
    expect(parseOutputSide('-1')).toBeNull();
    // O valor acima do limite é lido como está: quem recusa é `sideProblem`, não o parser.
    expect(parseOutputSide('9000')).toBe(9000);
  });

  it('recusa lado abaixo do mínimo, acima do lado do host e acima do teto de MP — mantendo o valor', () => {
    expect(sideProblem(MIN_OUTPUT_SIDE - 1, 'largura', RENDER_DESKTOP_LIMITS)).toContain('mínima');
    expect(sideProblem(9000, 'largura', RENDER_DESKTOP_LIMITS)).toContain('8192');
    expect(sideProblem(1920, 'largura', RENDER_DESKTOP_LIMITS)).toBeNull();

    const huge = outputProblem({ width: 9000, height: 1080 }, RENDER_DESKTOP_LIMITS);
    expect(huge?.level).toBe('error');
    expect(huge?.message).toContain('não foi ajustado');

    const webOver = outputProblem({ width: 5000, height: 1080 }, RENDER_WEB_LIMITS);
    expect(webOver?.level).toBe('error');

    // 7000×7000 = 49 MP: aceito no desktop (≤ 64 MP), mas com aviso (> 32 MP), não clamp.
    expect(outputProblem({ width: 7000, height: 7000 }, RENDER_DESKTOP_LIMITS)?.level).toBe('warning');
    expect(outputProblem({ width: 9000, height: 9000 }, RENDER_DESKTOP_LIMITS)?.level).toBe('error');
  });

  it('nunca deixa a saída sem formato e preserva a ordem canônica', () => {
    expect(formatProblem([])).toBe('Escolha pelo menos um formato.');
    expect(formatProblem(['png'])).toBeNull();
    expect(toggleFormat(['png'], 'png')).toEqual([]);
    expect(toggleFormat(['exr'], 'png')).toEqual(['png', 'exr']);
  });

  it('a pasta de saída exige caminho absoluto; vazio devolve ao host', () => {
    expect(outputDirProblem('')).toBeNull();
    expect(outputDirProblem('/home/projeto/Renderizacoes')).toBeNull();
    expect(outputDirProblem('C:\\Render')).toBeNull();
    expect(outputDirProblem('Renderizacoes')).toContain('absoluto');
  });

  it('M1 — valor já fora do limite abre com erro visível, valor preservado e campo marcado', () => {
    const markup = renderToStaticMarkup(
      createElement(OutputSection, {
        output: { ...DEFAULT_RENDER_OUTPUT, width: 9000, height: 1080 },
        capture: 'capture',
        capabilities: { limits: RENDER_DESKTOP_LIMITS, outputDir: true },
        advanced: false,
        onCommit: vi.fn(),
      }),
    );
    expect(markup).toContain('value="9000"');
    expect(markup).toContain('role="alert"');
    expect(markup).toContain('O valor não foi ajustado');
    expect(markup).toMatch(/id="rp-width"[^>]*aria-invalid="true"/);
  });

  it('preset de resolução só reconhece os pares exatos', () => {
    expect(resolutionPresetOf(1920, 1080)).toBe('hd');
    expect(resolutionPresetOf(2560, 1440)).toBe('qhd');
    expect(resolutionPresetOf(3840, 2160)).toBe('4k');
    expect(resolutionPresetOf(1921, 1080)).toBe('custom');
  });
});

describe('T-V1-051 — feature não anunciada fica desabilitada com motivo', () => {
  it('formato não anunciado vem desabilitado com motivo', () => {
    const formats = formatOptions(['png']);
    expect(formats.find((f) => f.value === 'png')?.disabled).toBe(false);
    const exr = formats.find((f) => f.value === 'exr');
    expect(exr?.disabled).toBe(true);
    expect(exr?.reason).toContain('F4');

    // W35a: amostras são inteiro livre de 1 a 65 536 (sem menu de presets).
    expect(samplesProblem(1)).toBeNull();
    expect(samplesProblem(65_536)).toBeNull();
    expect(samplesProblem(0)).toContain('1');
    expect(samplesProblem(65_537)).toContain('65536');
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
    status: { state: 'preview', backend: 'ready', message: 'ok' },
    capabilities: { limits: RENDER_DESKTOP_LIMITS, formats: ['png'], outputDir: false },
    ui: { ...DEFAULT_PANEL_UI, advanced: true, activeTab: 'output', openSections: ['quality', 'output'] },
    onProject: vi.fn(),
    onSession: vi.fn(),
    onPreview: vi.fn(),
    onUi: vi.fn(),
    ...over,
  });

  it('o painel desabilita EXR e a pasta sem anunciá-los, e mostra o campo livre de amostras', () => {
    const markup = renderToStaticMarkup(createElement(RenderPanel, props()));
    expect(markup).toContain('EXR — F4: formato ainda não produzido nesta fase.');
    expect(markup).toContain('Até eu parar');
    expect(markup).toContain('id="rp-samples"');
    expect(markup).toContain('só existe no renderizador desktop.');
    expect(markup).toMatch(/id="rp-folder"[^>]*disabled/);
  });

  it('A2 — mesmo sem `capabilities.formats`, a F1 mostra só PNG e desabilita EXR com a fase', () => {
    const markup = renderToStaticMarkup(
      createElement(RenderPanel, props({ capabilities: { limits: RENDER_DESKTOP_LIMITS, outputDir: true } })),
    );
    expect(markup).toContain('EXR — F4');
    expect(markup).toContain('PNG');
    // O default do schema (`png` + `exr`) não liga EXR na F1.
    expect(markup).toContain('1920×1080 · 16:9 · Captura · PNG · 64 amostras · 2,1 MP');
    expect(markup).not.toContain('PNG + EXR');
  });

  it('M2 — formatos são a interseção de `capabilities.formats` com `limits.formats`', () => {
    expect(announcedFormats({ formats: ['png', 'exr'], limits: RENDER_DESKTOP_LIMITS })).toEqual(['png']);
    expect(announcedFormats({ limits: RENDER_WEB_LIMITS })).toEqual(['png']);
    expect(announcedFormats({ formats: [], limits: RENDER_DESKTOP_LIMITS })).toEqual([]);

    const options = formatOptions(announcedFormats({ formats: ['png', 'exr'], limits: RENDER_WEB_LIMITS }));
    expect(options.filter((option) => !option.disabled).map((option) => option.value)).toEqual(['png']);

    // Reset usa o conjunto anunciado, nunca o default do schema.
    expect(F1_FORMATS).toEqual(['png']);
    expect(resetFormats(announcedFormats({ limits: RENDER_WEB_LIMITS }))).toEqual(['png']);
    // O que o projeto já tem fora do anúncio não aparece marcado nem entra no resumo.
    expect(visibleFormats(['png', 'exr'], ['png'])).toEqual(['png']);
    expect(visibleFormats(['exr'], ['png'])).toEqual(['png']);
  });

  it('só seções da fase atual ficam habilitadas; as demais trazem motivo e fase', () => {
    // O painel é dividido em abas: junta o markup das abas que trazem as seções conferidas.
    const markup = (['quality', 'sky', 'lighting', 'output'] as const)
      .map((activeTab) =>
        renderToStaticMarkup(createElement(RenderPanel, props({ ui: { ...DEFAULT_PANEL_UI, advanced: true, activeTab, openSections: [] } }))),
      )
      .join('');
    expect(markup).toContain('data-section="quality" data-enabled="true"');
    expect(markup).toContain('data-section="output" data-enabled="true"');
    expect(markup).toContain('data-section="shadows" data-enabled="true"');
    expect(markup).toContain('data-section="ground" data-enabled="true"');
    expect(markup).toContain('data-section="camera" data-enabled="true"');
    // W20b: a seção Céu e atmosfera saiu do anúncio F3 e agora está habilitada.
    expect(markup).toContain('data-section="atmosphere" data-enabled="true"');
    expect(markup).toContain('data-section="lighting" data-enabled="true"');
    expect(markup).toContain('data-section="textures" data-enabled="true"');
  });

  it('a seção de saída isola o aviso acima de 32 MP sem bloquear o valor', () => {
    const markup = renderToStaticMarkup(
      createElement(OutputSection, {
        output: { ...DEFAULT_RENDER_OUTPUT, width: 7000, height: 7000 },
        capture: 'capture',
        capabilities: { limits: RENDER_DESKTOP_LIMITS, outputDir: true },
        advanced: false,
        onCommit: vi.fn(),
      }),
    );
    expect(markup).toContain('7000×7000');
    expect(markup).toContain('acima de 32 MP');
  });
});
