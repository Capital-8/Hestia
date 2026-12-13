import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Icon, IconDefs } from '../Icon.tsx';
import { violacoes } from '../kit/kitRegras.ts';

const fontes = {
  'RenderStage.tsx': new URL('./RenderStage.tsx', import.meta.url),
  'RenderView.tsx': new URL('./RenderView.tsx', import.meta.url),
  'panel/MaterialsTab.tsx': new URL('./panel/MaterialsTab.tsx', import.meta.url),
  'useRenderViewMaterials.ts': new URL('./useRenderViewMaterials.ts', import.meta.url),
  'FamiliaSecoesAcabamento.tsx': new URL('../familia/FamiliaSecoesAcabamento.tsx', import.meta.url),
  'familia3dSonda.ts': new URL('../familia/familia3dSonda.ts', import.meta.url),
} as const;

const ler = (url: URL): string => readFileSync(url, 'utf8');

/**
 * Cor literal num bloco CSS: hex, rgb/hsl ou nome de cor. `transparent` fica de fora porque é
 * ausência de pintura, não cor de tema.
 */
const COR_LITERAL =
  /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})\b|\b(?:rgba?|hsla?)\(|\b(?:white|black|red|blue|green|yellow|orange|gray|grey|cyan|magenta|purple|silver|maroon|navy|teal|lime|olive|aqua|fuchsia)(?![\w-])/i;

function bloco(css: string, seletor: string): string {
  const escapado = seletor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = css.match(new RegExp(`(?:^|\\n)\\s*${escapado}\\s*\\{([^}]*)\\}`));
  return m?.[1] ?? '';
}

describe('conta-gotas de material: fonte sem cor fixa e sem estilo inline', () => {
  for (const [nome, url] of Object.entries(fontes)) {
    it(`${nome} não tem cor literal`, () => {
      expect(violacoes(ler(url)), nome).not.toContain('cor-fixa');
    });

    it(`${nome} não tem estilo inline solto`, () => {
      expect(ler(url), nome).not.toMatch(/\bstyle=\{\{/);
    });
  }
});

describe('conta-gotas de material: CSS usa os tokens do tema', () => {
  const css = ler(new URL('./renderView.css', import.meta.url));

  it('cursor do palco no conta-gotas é crosshair', () => {
    const m = css.match(
      /\.rv-stage\[data-eyedropper='true'\][\s\S]*?\.rv-canvas\s*\{([^}]*)\}/,
    );
    expect(m?.[1]).toContain('cursor: crosshair');
    expect(m?.[1]).not.toMatch(COR_LITERAL);
  });

  it('dica do conta-gotas usa acento do tema', () => {
    const dica = bloco(css, '.rp-mat-pick-hint');
    expect(dica).toContain('var(--accent-soft)');
    expect(dica).not.toMatch(COR_LITERAL);
  });

  it('botão do conta-gotas e a prévia ampliada usam tokens, sem fundo escuro embutido', () => {
    const botao = bloco(css, ".rp-mat-eyedropper[aria-pressed='true']");
    expect(botao).toContain('var(--accent)');
    expect(botao).toContain('var(--accent-fg)');
    expect(botao).not.toMatch(COR_LITERAL);

    const zoom = bloco(css, '.rp-sphere-hover-zoom');
    expect(zoom).toContain('var(--panel)');
    expect(zoom).not.toMatch(COR_LITERAL);

    const miniaturaCena = bloco(css, '.rp-scene-thumb');
    expect(miniaturaCena).toContain('var(--chrome)');
    expect(miniaturaCena).not.toMatch(COR_LITERAL);
  });

  it('esfera de material cai num token de tema quando não há cor de material', () => {
    const esfera = bloco(css, '.rp-sphere-css');
    expect(esfera).toContain('var(--rp-mat-color, var(--fg-faint))');
  });

  it('editor de material aberto pelo conta-gotas não usa brancos translúcidos fixos', () => {
    for (const seletor of ['.rp-ch-chip', '.rp-img-thumb', '.rp-img-thumb.has-map']) {
      expect(bloco(css, seletor), seletor).not.toMatch(COR_LITERAL);
    }
  });
});

describe('ícone do material no conta-gotas', () => {
  it('a esfera de Materiais usa tokens do tema, não o azul fixo do tema escuro', () => {
    const html = renderToStaticMarkup(createElement(Icon, { name: 'materialSphere' }));
    expect(html).toContain('fill="var(--accent)"');
    expect(html).toContain('fill="var(--accent-fg)"');
    expect(html).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });

  it('o volume da esfera não tem o azul-profundo fixo', () => {
    const defs = renderToStaticMarkup(createElement(IconDefs));
    expect(defs).toContain('var(--accent-soft)');
    expect(defs).not.toContain('#00243f');
  });

  it('o ícone do conta-gotas herda a cor do texto (tema claro e escuro)', () => {
    const html = renderToStaticMarkup(createElement(Icon, { name: 'eyedropper' }));
    expect(html).toContain('stroke="currentColor"');
    expect(html).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });
});
