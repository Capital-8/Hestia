import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./vegetacao.css', import.meta.url), 'utf8');

function bloco(seletor: string): string {
  const i = css.indexOf(`${seletor} {`);
  if (i < 0) throw new Error(`regra não encontrada: ${seletor}`);
  return css.slice(i, css.indexOf('}', i));
}

/*
 * Barra de vegetação em tela estreita e nos textos longos dos 7 idiomas: a faixa e o grupo do painel podem encolher e
 * quebrar linha, sem cortar o último controle. A espécie, a mistura e o vento ficam no painel lateral.
 */
describe('barra de opções da vegetação', () => {
  it('a faixa pode encolher e quebrar linha dentro da barra de opções', () => {
    const r = bloco('.veg-faixa');
    expect(r).toContain('flex-wrap: wrap');
    expect(r).toContain('min-width: 0');
    expect(r).toContain('max-width: 100%');
  });

  it('o grupo do vento quebra linha e pode encolher, sem cortar o último controle', () => {
    const r = bloco('.veg-grupo');
    expect(r).toContain('flex-wrap: wrap');
    expect(r).toContain('min-width: 0');
    expect(r).toContain('max-width: 100%');
  });
});
