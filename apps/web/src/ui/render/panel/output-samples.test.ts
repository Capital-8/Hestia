/**
 * W35a — Saída: campo livre de amostras (1..65 536) e "Até eu parar". Sem clamp: valor fora da
 * faixa vira erro; a opção sem alvo desabilita o número.
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_RENDER_OUTPUT, RENDER_DESKTOP_LIMITS } from '@hestia/model';
import { OutputSection } from './OutputSection.tsx';
import { outputSummary, samplesProblem } from './limits.ts';

const markup = (output: Partial<typeof DEFAULT_RENDER_OUTPUT>): string =>
  renderToStaticMarkup(
    createElement(OutputSection, {
      output: { ...DEFAULT_RENDER_OUTPUT, ...output },
      capture: 'capture',
      capabilities: { limits: RENDER_DESKTOP_LIMITS, outputDir: true },
      advanced: false,
      onCommit: vi.fn(),
    }),
  );

describe('W35a — amostras livres no painel', () => {
  it('mostra o campo livre e o valor literal no resumo', () => {
    const html = markup({ samples: 1_000 });
    expect(html).toMatch(/id="rp-samples"[^>]*value="1000"/);
    expect(html).toContain('Até eu parar');
    expect(outputSummary({ ...DEFAULT_RENDER_OUTPUT, samples: 1_000 }, 'capture')).toContain('1000 amostras');
  });

  it('"Até eu parar" desabilita o número e muda o resumo', () => {
    const html = markup({ samples: 64, untilStopped: true });
    expect(html).toMatch(/id="rp-samples"[^>]*disabled/);
    expect(html).toMatch(/id="rp-samples-until"[^>]*checked/);
    expect(outputSummary({ ...DEFAULT_RENDER_OUTPUT, samples: 64, untilStopped: true }, 'capture')).toContain('até parar');
  });

  it('recusa 0, 65 537 e fração sem arredondar', () => {
    expect(samplesProblem(1)).toBeNull();
    expect(samplesProblem(65_536)).toBeNull();
    expect(samplesProblem(0)).not.toBeNull();
    expect(samplesProblem(65_537)).not.toBeNull();
    expect(samplesProblem(1.5)).not.toBeNull();
  });

  it('valor legado 0 (auto) aparece com o padrão do still', () => {
    const html = markup({ samples: 0 });
    expect(html).toMatch(/id="rp-samples"[^>]*value="16"/);
  });
});
