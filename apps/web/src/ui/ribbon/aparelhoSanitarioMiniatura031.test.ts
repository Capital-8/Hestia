import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { familiaDaBiblioteca, type Familia } from '@hestia/model';
import { Miniatura } from './../PaletaMoveis.tsx';
import { limparCacheSilhuetasMep } from './../miniaturaMep.ts';
import { PALETA_APARELHOS } from './aparelhoSanitario.ts';

/*
 * Ficha hidro-aparelhos (031), A1: na paleta "Aparelho sanitário" as miniaturas (SVG da silhueta e imagem 3D) estouravam o
 * cartão e a área vazada recebia o clique do cartão vizinho (o meio do Vaso sanitário pegava o Lavatório). O CSS prende a
 * miniatura ao cartão e impede que ela intercepte o clique.
 */

const CSS = readFileSync(new URL('./aparelhoSanitario.css', import.meta.url), 'utf8');
const bloco = (seletor: string): string => new RegExp(`${seletor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(CSS)?.[1] ?? '';

function familia(id: string): Familia {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
}

describe('miniaturas presas aos cartões da paleta de aparelhos (031 A1)', () => {
  it('o cartão contém a miniatura (sem vazar e sem interceptar o clique do vizinho)', () => {
    const cartao = bloco('.apar-cartao');
    expect(cartao).toMatch(/overflow:\s*hidden/);
    expect(cartao).toMatch(/min-width:\s*0/);
    expect(cartao).toMatch(/box-sizing:\s*border-box/);
    expect(CSS).toMatch(/\.apar-cartao\s*>\s*svg,\s*\.apar-cartao\s*>\s*img,\s*\.apar-cartao\s*>\s*\.rv-thumb-svg/);
    const miniatura = CSS.slice(CSS.indexOf('.apar-cartao > svg'));
    expect(miniatura).toMatch(/max-width:\s*100%/);
    expect(miniatura).toMatch(/max-height:\s*var\(--thumb-lg-h\)/);
    expect(miniatura).toMatch(/object-fit:\s*contain/);
    expect(miniatura).toMatch(/pointer-events:\s*none/);
  });

  it('cada cartão traz uma única miniatura com classe visual (SVG ou imagem) e o nome do aparelho', () => {
    const html = PALETA_APARELHOS.filter((g) => g.id === 'banho')
      .flatMap((g) => g.familias)
      .map((id) => renderToStaticMarkup(createElement('button', { className: 'apar-cartao', 'data-familia': id }, createElement(Miniatura, { familia: familia(id), imediata: true }), createElement('span', null, familia(id).nome))))
      .join('');
    // Quatro aparelhos no grupo Banho, cada um com o próprio SVG (o cartão não herda o vizinho).
    expect((html.match(/class="rv-thumb-svg"/g) ?? []).length).toBe(4);
    expect(html).toContain('Vaso sanitário');
    expect(html).toContain('Lavatório de parede');
    expect(html).toContain('Chuveiro elétrico');
  });

  it('o desenho da miniatura não muda o cache e continua colorido', () => {
    limparCacheSilhuetasMep();
    const f = familia('fam_lavatorio');
    const html = renderToStaticMarkup(createElement(Miniatura, { familia: f, imediata: true }));
    expect(html).toContain('class="rv-thumb-svg"');
    expect(html).not.toContain('pal-mini-espera');
  });
});
