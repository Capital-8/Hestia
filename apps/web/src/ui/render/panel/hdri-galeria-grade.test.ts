/**
 * Grade da galeria HDRI (0.3.0, ajuste de layout): cartões em grade regular, item aplicado com aria-pressed.
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HdriSection } from './HdriSection.tsx';

describe('galeria HDRI — grade e estado aplicado', () => {
  it('usa grade regular de cartões e marca o item aplicado com aria-pressed', () => {
    const marcado = renderToStaticMarkup(
      createElement(HdriSection, {
        skybox: { file: 'hdri-estudio.hdr', rotation: 0, brightness: 1, sunFromBrightest: true, showBackground: false },
        onCommit: () => undefined,
      }),
    );
    expect(marcado).toContain('rp-mat-grid');
    expect((marcado.match(/class="rp-mat-card"/g) ?? []).length).toBe(6);
    expect(marcado).toMatch(/aria-pressed="true"[^>]*data-hdri-gallery="estudio"|data-hdri-gallery="estudio"[^>]*aria-pressed="true"/);
    expect(marcado).toMatch(/aria-pressed="false"[^>]*data-hdri-gallery="ceu-limpo"|data-hdri-gallery="ceu-limpo"[^>]*aria-pressed="false"/);
  });
});
