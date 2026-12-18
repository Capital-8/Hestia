import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./vegetacao.css', import.meta.url), 'utf8');

function bloco(seletor: string): string {
  const i = css.indexOf(`${seletor} {`);
  if (i < 0) throw new Error(`regra não encontrada: ${seletor}`);
  return css.slice(i, css.indexOf('}', i));
}

/*
 * Barra de vegetação em tela estreita e nos textos longos dos 7 idiomas: a fileira de espécies rola sem comprimir os
 * nomes (cada um mantém 58 px e quebra dentro do próprio botão), a faixa e o grupo de vento podem encolher/quebrar, e o
 * último controle ("Seguir a direção do sol") não é cortado à direita.
 */
describe('barra de opções da vegetação', () => {
  it('a faixa pode encolher e quebrar linha dentro da barra de opções', () => {
    const r = bloco('.veg-faixa');
    expect(r).toContain('flex-wrap: wrap');
    expect(r).toContain('min-width: 0');
    expect(r).toContain('max-width: 100%');
  });

  it('a lista de espécies rola horizontalmente e cada botão não encolhe', () => {
    const lista = bloco('.veg-especies');
    expect(lista).toContain('overflow-x: auto');
    expect(lista).toContain('min-width: 0');
    const botao = bloco('.veg-esp');
    expect(botao).toContain('flex: none');
    expect(botao).toContain('width: 58px');
  });

  it('o nome da espécie quebra dentro da própria célula em vez de se sobrepor ao vizinho', () => {
    const nome = bloco('.veg-esp .veg-nome');
    expect(nome).toContain('overflow-wrap: anywhere');
    expect(nome).toContain('max-width: 100%');
  });

  it('o grupo do vento quebra linha e pode encolher, sem cortar o último controle', () => {
    const r = bloco('.veg-grupo');
    expect(r).toContain('flex-wrap: wrap');
    expect(r).toContain('min-width: 0');
    expect(r).toContain('max-width: 100%');
  });
});
