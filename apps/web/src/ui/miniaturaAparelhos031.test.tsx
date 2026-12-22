import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { familiaDaBiblioteca, type Familia } from '@hestia/model';
import { MINIATURA_LG } from './miniaturas.ts';
import { Miniatura } from './PaletaMoveis.tsx';
import { ehFamiliaMep, limparCacheSilhuetasMep, silhuetaMep, silhuetaMepEmCache } from './miniaturaMep.ts';

/*
 * Ficha hidro-aparelhos (031): a paleta "Aparelho sanitário" mostrava os cartões de lavatório, chuveiro elétrico e chuveiro
 * com misturador com o retângulo cinza de espera (a miniatura de peças resolvia vazia). Eles têm corpos 3D: a silhueta
 * isométrica pintada por material é a imagem do cartão, guardada em cache por família/tamanho.
 */

const APARELHOS = ['fam_lavatorio', 'fam_chuveiro_eletrico', 'fam_chuveiro_misturador'] as const;

function familia(id: string): Familia {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
}

describe('miniaturas dos aparelhos sanitários (031)', () => {
  it('lavatório, chuveiro elétrico e chuveiro com misturador têm silhueta com triângulos coloridos e imagem no cartão', () => {
    limparCacheSilhuetasMep();
    for (const id of APARELHOS) {
      const f = familia(id);
      expect(ehFamiliaMep(f), id).toBe(true);
      const silhueta = silhuetaMep(f, MINIATURA_LG.largura, MINIATURA_LG.altura);
      expect(silhueta, id).not.toBeNull();
      expect(silhueta!.triangulos.length, id).toBeGreaterThan(4);
      expect(silhueta!.triangulos.some((t) => /^rgb\(\d+,\d+,\d+\)$/.test(t.cor)), id).toBe(true);
      expect(silhueta!.arestas.length, id).toBeGreaterThan(0);
      expect(silhuetaMepEmCache(f, MINIATURA_LG.largura, MINIATURA_LG.altura), id).toBe(true);

      // Segunda chamada vem do cache: mesmo objeto (não recalcula a geometria nem a malha).
      expect(silhuetaMep(f, MINIATURA_LG.largura, MINIATURA_LG.altura)).toBe(silhueta);

      const html = renderToStaticMarkup(createElement(Miniatura, { familia: f, imediata: true }));
      expect(html, id).toContain('class="rv-thumb-svg"');
      expect(html, id).toContain('<path');
      expect(html, id).not.toContain('pal-mini-espera');
    }
  });

  it('antes da silhueta ficar pronta, o cartão com `imediata` já mostra a elevação colorida (nunca o retângulo cinza de espera)', () => {
    limparCacheSilhuetasMep();
    const f = familia('fam_chuveiro_eletrico');
    const html = renderToStaticMarkup(createElement(Miniatura, { familia: f, imediata: true }));
    expect(html).not.toContain('pal-mini-espera');
    expect(html).toContain('<rect');
    expect(html).toContain('var(--fam-corpo)');
  });
});
